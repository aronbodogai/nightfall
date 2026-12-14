// One room = one Durable Object. It holds the authoritative game, runs the pure engine on every accepted
// intent, stores the result before acknowledging it (NFR-REL-4) and sends each connected viewer its own
// projection (NFR-SEC-1). The Storyteller has its own credential; only it may send host intents (NFR-GAME-1).
import { DurableObject } from 'cloudflare:workers';
import type { z } from 'zod';
import { applyAction, createGame, GAME_LIMIT, LOBBY_LIMIT, type Action, type Result } from '../shared/game';
import { isHostIntent, type Intent } from '../shared/intents';
import { project, quietVersion, type Viewer } from '../shared/projection';
import { clientMessage, MAX_MESSAGE, type createInput, type ErrorCode, type joinInput, type ServerMessage } from '../shared/protocol';
import type { Game } from '../shared/state';
import type { RoomView } from '../shared/views';
import type { Env } from './env';
import { fingerprint, makeToken } from './identity';

const PAIRING_LIFETIME = 10 * 60 * 1000;
const AGENT_PRESENCE = 60 * 1000;
const MAX_TV = 4;
const MAX_SPECTATORS = 8;

type Role = 'host' | 'player' | 'spectator' | 'tv';
/** How long wait_for_change holds a request open; well under the edge's 100-second idle limit. */
export const WAIT_MS = 50_000;
export type AgentSnapshot = { view: RoomView; serverNow: number; lastSeq: number; previous?: RoomView };

interface Credential {
  id: string; // 'host', a player id (p1…), 'spectator1…' or 'tv1…'
  role: Role;
  hash: string;
  principal: string | null;
  lastSeq: number;
  lastPairing?: string;
}

interface RoomRecord {
  code: string;
  owner: string;
  game: Game;
  initial: { seed: number; agentsAllowed: boolean };
  credentials: Credential[];
  viewers: number;
  expires: number;
  pairing: { code: string; expires: number } | null;
}

interface Attachment {
  id?: string;
  version?: string;
  messages: number[];
}

type Reply<T> = { ok: true; data: T } | { ok: false; code: ErrorCode };
const reject = (code: ErrorCode): Reply<never> => ({ ok: false, code });

const viewerOf = (credential: Credential): Viewer =>
  credential.role === 'player' ? { role: 'player', pid: credential.id } : { role: credential.role };

export class Room extends DurableObject<Env> {
  private sql = this.ctx.storage.sql;
  private changes = new Set<() => void>();
  // The last view each agent seat was sent, so a wait can answer with only what changed. Lost on eviction,
  // which only means the next wait sends the whole view again.
  private agentSent = new Map<string, RoomView>();
  private agentSeen = new Map<string, number>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql.exec('CREATE TABLE IF NOT EXISTS snapshot (id INTEGER PRIMARY KEY, data TEXT NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY, data TEXT NOT NULL)');
  }

  private load(): RoomRecord | null {
    const row = this.sql.exec<{ data: string }>('SELECT data FROM snapshot WHERE id = 1').toArray()[0];
    return row ? JSON.parse(row.data) as RoomRecord : null;
  }

  private persist(record: RoomRecord, action?: Action) {
    this.ctx.storage.transactionSync(() => {
      this.sql.exec('INSERT OR REPLACE INTO snapshot VALUES (1, ?)', JSON.stringify(record));
      if (action) this.sql.exec('INSERT INTO events (data) VALUES (?)', JSON.stringify(action));
    });
    this.ctx.waitUntil(this.ctx.storage.setAlarm(record.expires));
  }

  // One JSON line per room event, with the room code and phase; never tokens or names (NFR-OBS-1).
  private log(record: RoomRecord, event: string, extra: Record<string, string | number> = {}) {
    const { game } = record;
    console.log(JSON.stringify({ event, code: record.code, phase: game.phase, day: game.day, night: game.night, ...extra }));
  }

  private online(record: RoomRecord) {
    const now = Date.now();
    const ids = new Set<string>();
    for (const socket of this.ctx.getWebSockets()) {
      const id = (socket.deserializeAttachment() as Attachment).id;
      if (id) ids.add(id);
    }
    for (const [id, seen] of this.agentSeen) if (now - seen < AGENT_PRESENCE && record.credentials.some((entry) => entry.id === id)) ids.add(id);
    return ids;
  }

  private view(record: RoomRecord, credential: Credential): RoomView {
    return project(record.game, viewerOf(credential), this.online(record));
  }

  async initialize(code: string, owner: string, data: z.infer<typeof createInput>, principal: string | null): Promise<Reply<{ code: string; token: string; role: 'host' }>> {
    const secret = makeToken();
    const hash = await fingerprint(secret);
    if (this.load()) return reject('conflict');
    const seed = crypto.getRandomValues(new Int32Array(1))[0] ?? 1;
    const record: RoomRecord = {
      code, owner,
      game: createGame(seed, data.agentsAllowed),
      initial: { seed, agentsAllowed: data.agentsAllowed },
      credentials: [{ id: 'host', role: 'host', hash, principal, lastSeq: 0 }],
      viewers: 0,
      expires: Date.now() + LOBBY_LIMIT,
      pairing: null,
    };
    this.persist(record);
    this.log(record, 'create');
    return { ok: true, data: { code, token: secret, role: 'host' } };
  }

  exists(): Reply<{ open: boolean }> {
    const record = this.load();
    return record && Date.now() < record.expires ? { ok: true, data: { open: true } } : reject('not_found');
  }

  async join(data: z.infer<typeof joinInput>, principal: string | null): Promise<Reply<{ code: string; token: string; role: Role }>> {
    const secret = makeToken();
    const hash = await fingerprint(secret);
    const record = this.load();
    const at = Date.now();
    if (!record || at >= record.expires) return reject('not_found');
    if (data.role === 'tv' && (!record.pairing || record.pairing.code !== data.pairing || at >= record.pairing.expires)) return reject('pair_invalid');
    if (data.role !== 'player') {
      const count = record.credentials.filter((entry) => entry.role === data.role).length;
      if (count >= (data.role === 'tv' ? MAX_TV : MAX_SPECTATORS)) return reject('viewer_full');
      record.viewers += 1;
      record.credentials.push({ id: `${data.role}${record.viewers}`, role: data.role, hash, principal, lastSeq: 0 });
      this.persist(record);
      this.log(record, 'join', { role: data.role });
      return { ok: true, data: { code: record.code, token: secret, role: data.role } };
    }
    const action: Action = { type: 'join', name: data.name, kind: principal ? 'agent' : 'human', at };
    const result = applyAction(record.game, action);
    if (result.error || !result.joined) return reject(result.error ?? 'internal');
    record.credentials.push({ id: result.joined, role: 'player', hash, principal, lastSeq: 0 });
    this.saveGame(record, result, action);
    return { ok: true, data: { code: record.code, token: secret, role: 'player' } };
  }

  fetch(request: Request) {
    const record = this.load();
    if (!record || Date.now() >= record.expires) return new Response(null, { status: 404 });
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response(null, { status: 426 });
    if (this.ctx.getWebSockets().length >= 48) return new Response(null, { status: 429 });
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    pair[1].serializeAttachment({ messages: [] } satisfies Attachment);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  private send(socket: WebSocket, message: ServerMessage) {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
  }

  private sendView(socket: WebSocket, attachment: Attachment, record: RoomRecord, credential: Credential) {
    const view = this.view(record, credential);
    if (view.version === attachment.version) return;
    attachment.version = view.version;
    socket.serializeAttachment(attachment);
    this.send(socket, { type: 'view', view, serverNow: Date.now(), lastSeq: credential.lastSeq });
  }

  private publish(record: RoomRecord) {
    for (const socket of this.ctx.getWebSockets()) {
      const attachment = socket.deserializeAttachment() as Attachment;
      const credential = record.credentials.find(({ id }) => id === attachment.id);
      if (credential) this.sendView(socket, attachment, record, credential);
    }
    for (const notify of this.changes) notify();
  }

  private closeSeat(id: string, reason: 'kicked' | 'replaced', except?: WebSocket) {
    for (const socket of this.ctx.getWebSockets()) {
      if (socket === except || (socket.deserializeAttachment() as Attachment).id !== id) continue;
      this.send(socket, { type: 'closed', reason });
      socket.close(reason === 'kicked' ? 4001 : 4000, reason);
    }
  }

  private saveGame(record: RoomRecord, result: Result, action: Action) {
    const previous = record.game;
    const game = result.game;
    record.game = game;
    if (!game.locked) record.expires = action.at + LOBBY_LIMIT;
    if (game.locked && !previous.locked) record.expires = action.at + GAME_LIMIT;
    if (game.phase === 'over' && previous.phase !== 'over') this.ctx.waitUntil(this.env.DIRECTORY.getByName(record.owner).remove(record.code));
    // A removed or departed player's credential stops working at once.
    for (const id of result.removed ?? []) {
      record.credentials = record.credentials.filter((entry) => entry.id !== id);
      this.closeSeat(id, 'kicked');
    }
    this.persist(record, action);
    if (action.type === 'join' || action.type === 'leave') this.log(record, action.type);
    else if (game.phase !== previous.phase || game.day !== previous.day || game.night !== previous.night) this.log(record, 'phase');
    else if (action.type === 'new_game' || action.type === 'start_game' || action.type === 'declare_winner') this.log(record, action.type);
    if (game.winner && !previous.winner) this.log(record, 'end', { winner: game.winner });
    this.publish(record);
  }

  private applyIntent(record: RoomRecord, actor: Credential, message: Intent, at: number): Reply<{ pairing?: string }> {
    if (message.seq <= actor.lastSeq) {
      return { ok: true, data: message.seq === actor.lastSeq && actor.lastPairing ? { pairing: actor.lastPairing } : {} };
    }
    const host = isHostIntent(message);
    if (host !== (actor.role === 'host')) return reject('forbidden');
    if (actor.role !== 'host' && actor.principal && !record.game.agentsAllowed) return reject('agents_disabled');
    if (message.type === 'pair_tv') {
      const number = crypto.getRandomValues(new Uint32Array(1))[0] ?? 0;
      const pairing = (number % 1_000_000).toString().padStart(6, '0');
      record.pairing = { code: pairing, expires: at + PAIRING_LIFETIME };
      actor.lastSeq = message.seq;
      actor.lastPairing = pairing;
      this.persist(record);
      return { ok: true, data: { pairing } };
    }
    const { seq: _seq, ...command } = message;
    const action: Action = command.type === 'leave'
      ? { type: 'leave', pid: actor.id, at }
      : host ? { ...command, by: 'host', at } as Action : { ...command, by: actor.id, at } as Action;
    const result = applyAction(record.game, action);
    if (result.error) return reject(result.error);
    actor.lastSeq = message.seq;
    delete actor.lastPairing;
    this.saveGame(record, result, action);
    return { ok: true, data: {} };
  }

  async webSocketMessage(socket: WebSocket, raw: string | ArrayBuffer) {
    const at = Date.now();
    const attachment = socket.deserializeAttachment() as Attachment;
    attachment.messages = attachment.messages.filter((time) => time > at - 1000);
    if (attachment.messages.length >= 20) {
      this.send(socket, { type: 'error', code: 'rate_limit' });
      return;
    }
    attachment.messages.push(at);
    socket.serializeAttachment(attachment);
    if (typeof raw !== 'string' || raw.length > MAX_MESSAGE) {
      this.send(socket, { type: 'error', code: 'too_large' });
      return;
    }
    let value: unknown;
    try {
      value = JSON.parse(raw);
    } catch {
      value = undefined;
    }
    const parsed = clientMessage.safeParse(value);
    if (!parsed.success) {
      const seq = (value as { seq?: unknown } | undefined)?.seq;
      this.send(socket, { type: 'error', code: 'bad_input', ...(typeof seq === 'number' ? { seq } : {}) });
      return;
    }
    const message = parsed.data;
    const hash = message.type === 'auth' && !attachment.id ? await fingerprint(message.token) : null;
    const record = this.load();
    if (!record || at >= record.expires) {
      this.send(socket, { type: 'error', code: 'not_found' });
      socket.close(4004, 'not_found');
      return;
    }
    if (message.type === 'auth') {
      const credential = record.credentials.find((entry) => entry.hash === hash && entry.principal === null);
      if (!credential) {
        this.send(socket, { type: 'error', code: 'forbidden' });
        socket.close(4001, 'forbidden');
        return;
      }
      // One live connection per seat: the newest one wins (NFR-REL-3).
      this.closeSeat(credential.id, 'replaced', socket);
      attachment.id = credential.id;
      socket.serializeAttachment(attachment);
      this.publish(record);
      return;
    }
    const credential = record.credentials.find(({ id }) => id === attachment.id);
    if (!credential) {
      this.send(socket, { type: 'error', code: 'forbidden' });
      return;
    }
    if (message.type === 'ping') {
      this.send(socket, { type: 'pong', sentAt: message.sentAt, serverNow: Date.now() });
      return;
    }
    const result = this.applyIntent(record, credential, message, at);
    if (!result.ok) this.log(record, 'refused', { error: result.code });
    this.send(socket, result.ok ? { type: 'ack', seq: message.seq, ...result.data } : { type: 'error', code: result.code, seq: message.seq });
  }

  webSocketClose(socket: WebSocket, code: number) {
    socket.close(code === 1005 || code === 1006 || code === 1015 ? 1000 : code);
    const record = this.load();
    if (record) this.publish(record);
  }

  async alarm() {
    const record = this.load();
    if (!record) return;
    if (Date.now() >= record.expires) {
      for (const socket of this.ctx.getWebSockets()) {
        this.send(socket, { type: 'closed', reason: 'ended' });
        socket.close(4004, 'ended');
      }
      this.log(record, 'close');
      await this.env.DIRECTORY.getByName(record.owner).remove(record.code);
      if (this.env.LOCAL_DEV === '1') await this.env.DIRECTORY.getByName('local-health').remove(record.code);
      await this.ctx.storage.deleteAll();
      return;
    }
    await this.ctx.storage.setAlarm(record.expires);
  }

  // A finished game as seed + action log that replays exactly (NFR-OBS-2). Player names are replaced.
  async export(secret: string) {
    const hash = await fingerprint(secret);
    const record = this.load();
    if (!record) return reject('not_found');
    if (!record.credentials.some((actor) => actor.hash === hash && actor.role === 'host')) return reject('forbidden');
    if (record.game.phase !== 'over') return reject('export_unavailable');
    let joined = 0;
    const actions = this.sql.exec<{ data: string }>('SELECT data FROM events ORDER BY id').toArray().map(({ data }) => {
      const action = JSON.parse(data) as Action;
      return action.type === 'join' ? { ...action, name: `Player ${++joined}` } : action;
    });
    return { ok: true as const, data: { initial: record.initial, actions } };
  }

  async diagnostics() {
    const record = this.load();
    return record ? {
      code: record.code, phase: record.game.phase, day: record.game.day, seats: record.game.seats.length,
      sockets: this.ctx.getWebSockets().length, alarm: await this.ctx.storage.getAlarm(),
    } : null;
  }

  private agent(record: RoomRecord | null, hash: string, principal: string) {
    if (!record || Date.now() >= record.expires) return null;
    const actor = record.credentials.find((entry) => entry.hash === hash && entry.principal === principal);
    if (actor) this.agentSeen.set(actor.id, Date.now());
    return actor ?? null;
  }

  async agentAction(secret: string, principal: string, intent: Intent): Promise<Reply<{ pairing?: string }>> {
    const hash = await fingerprint(secret);
    const record = this.load();
    const actor = this.agent(record, hash, principal);
    if (!record || !actor) return reject(record ? 'forbidden' : 'not_found');
    return this.applyIntent(record, actor, intent, Date.now());
  }

  async agentView(secret: string, principal: string, after?: string): Promise<Reply<AgentSnapshot>> {
    const hash = await fingerprint(secret);
    const record = this.load();
    const actor = this.agent(record, hash, principal);
    if (!record || !actor) return reject(record ? 'forbidden' : 'not_found');
    // Agents poll; who is online flickers as they come and go, so their version leaves presence out and a
    // wait only wakes for a change in the game itself.
    const snapshot = (current: RoomRecord, credential: Credential) => {
      const view = this.view(current, credential);
      return { view: { ...view, version: quietVersion(view) } as RoomView, serverNow: Date.now(), lastSeq: credential.lastSeq };
    };
    // Attach the view this seat saw last when it is the one the agent is waiting from, then remember this one.
    const deliver = (data: AgentSnapshot): Reply<AgentSnapshot> => {
      const previous = this.agentSent.get(actor.id);
      this.agentSent.set(actor.id, data.view);
      return { ok: true, data: previous && after !== undefined && previous.version === after ? { ...data, previous } : data };
    };
    const current = snapshot(record, actor);
    if (current.view.version !== after) return deliver(current);
    return new Promise((resolve) => {
      const finish = (response: Reply<AgentSnapshot>) => {
        clearTimeout(timeout);
        this.changes.delete(notify);
        resolve(response);
      };
      const latest = () => {
        const next = this.load();
        const credential = next?.credentials.find((entry) => entry.hash === hash && entry.principal === principal);
        return next && credential && Date.now() < next.expires ? snapshot(next, credential) : null;
      };
      const notify = () => {
        const data = latest();
        if (!data) finish(reject('not_found'));
        else if (data.view.version !== after) finish(deliver(data));
      };
      const timeout = setTimeout(() => {
        const data = latest();
        finish(data ? deliver(data) : reject('not_found'));
      }, WAIT_MS);
      this.changes.add(notify);
    });
  }
}
