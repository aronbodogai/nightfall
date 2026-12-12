import { env, evictDurableObject, runDurableObjectAlarm, runInDurableObject, SELF } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import type { Session, ServerMessage } from '../../src/shared/protocol';
import { hostIntentSchemas } from '../../src/shared/intents';
import { BASE_ROLES } from '../../src/shared/roles';
import type { HostView, PlayerView, RoomView } from '../../src/shared/views';
import type { Env } from '../../src/worker/env';

const bindings = env as unknown as Env;

// One valid example of every Storyteller intent (without seq).
function hostIntentSamples(pid: string): Record<keyof typeof hostIntentSchemas, Record<string, unknown>> {
  return {
    set_agents: { type: 'set_agents', allowed: false }, pair_tv: { type: 'pair_tv' }, kick: { type: 'kick', pid },
    seat_move: { type: 'seat_move', pid, to: 0 }, toggle_traveller: { type: 'toggle_traveller', pid },
    set_selection: { type: 'set_selection', ids: [] }, random_selection: { type: 'random_selection' },
    set_script: { type: 'set_script', script: null }, deal: { type: 'deal' }, toggle_fabled: { type: 'toggle_fabled', id: 'djinn' },
    set_ghost_votes: { type: 'set_ghost_votes', on: false }, start_game: { type: 'start_game' },
    seat_traveller: { type: 'seat_traveller', pid, role: 'wanderer', alignment: 'good', after: null },
    set_player: { type: 'set_player', pid, role: 'shade' }, set_flag: { type: 'set_flag', pid, flag: 'drunk', value: true },
    set_alive: { type: 'set_alive', pid, alive: false }, set_reminders: { type: 'set_reminders', pid, reminders: ['x'] },
    private_message: { type: 'private_message', pid, text: 'x' }, broadcast: { type: 'broadcast', text: 'x' },
    send_minion_info: { type: 'send_minion_info' }, send_demon_info: { type: 'send_demon_info' },
    prompt: { type: 'prompt', key: 'k' }, host_choose: { type: 'host_choose', key: 'k', pid },
    set_choose: { type: 'set_choose', key: 'k', n: 1 }, send_info: { type: 'send_info', key: 'k', text: 'x' },
    next_step: { type: 'next_step' }, prev_step: { type: 'prev_step' }, goto_step: { type: 'goto_step', index: 0 },
    toggle_death: { type: 'toggle_death', pid }, start_day: { type: 'start_day' }, toggle_noms: { type: 'toggle_noms' },
    accept_request: { type: 'accept_request', id: 1 }, drop_request: { type: 'drop_request', id: 1 },
    open_vote: { type: 'open_vote', nominator: pid, nominee: pid }, open_exile: { type: 'open_exile', caller: null, target: pid },
    host_vote: { type: 'host_vote', pid, yes: true }, cancel_vote: { type: 'cancel_vote' }, close_vote: { type: 'close_vote' },
    resolve_duel: { type: 'resolve_duel', id: 1, kill: true }, end_day: { type: 'end_day', mode: 'none' },
    force_night: { type: 'force_night' }, force_day: { type: 'force_day' },
    declare_winner: { type: 'declare_winner', side: 'evil' }, new_game: { type: 'new_game' },
  };
}
const post = (path: string, body: unknown) => SELF.fetch(`http://localhost${path}`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});

async function seat(response: Response) {
  expect(response.status).toBe(200);
  return (await response.json() as { data: Session }).data;
}

async function connect(session: Session) {
  const response = await SELF.fetch(`http://localhost/api/rooms/${session.code}/socket`, { headers: { Upgrade: 'websocket' } });
  expect(response.status).toBe(101);
  const socket = response.webSocket!;
  const frames: ServerMessage[] = [];
  const closed: number[] = [];
  socket.addEventListener('message', (event) => { frames.push(JSON.parse(event.data as string) as ServerMessage); });
  socket.addEventListener('close', (event) => { closed.push(event.code); });
  socket.accept();
  socket.send(JSON.stringify({ type: 'auth', token: session.token }));
  await expect.poll(() => frames.find(({ type }) => type === 'view')).toBeDefined();
  return { socket, frames, closed, send: (value: unknown) => socket.send(JSON.stringify(value)) };
}

const view = (frames: ServerMessage[]): RoomView | undefined => {
  const last = frames.filter((frame) => frame.type === 'view').at(-1);
  return last && last.type === 'view' ? last.view : undefined;
};
const hostView = (frames: ServerMessage[]) => view(frames) as HostView | undefined;
const playerView = (frames: ServerMessage[]) => view(frames) as PlayerView | undefined;
const publicOf = (frames: ServerMessage[]) => view(frames) as Exclude<RoomView, HostView> | undefined;

describe('Durable Object transport', () => {
  it('runs a game over sockets: host-only intents, private frames, persistence and reconnects', async () => {
    const host = await seat(await post('/api/rooms', { agentsAllowed: false }));
    const players = await Promise.all(['Anna', 'Bence', 'Csilla', 'Dani', 'Eszter'].map(async (name) => seat(await post(`/api/rooms/${host.code}/join`, { name, role: 'player' }))));
    const watcher = await seat(await post(`/api/rooms/${host.code}/join`, { name: 'Watcher', role: 'spectator' }));
    const storyteller = await connect(host);
    const anna = await connect(players[0]!);
    const bence = await connect(players[1]!);
    const audience = await connect(watcher);
    try {
      await expect.poll(() => hostView(storyteller.frames)?.game.seats.length).toBe(5);
      // NFR-GAME-1: every Storyteller intent sent from a player seat is refused.
      const samples = hostIntentSamples('p1');
      expect(Object.keys(samples).sort()).toEqual(Object.keys(hostIntentSchemas).sort());
      // Sent in batches under the 20-messages-per-second socket limit.
      for (const [index, sample] of Object.values(samples).entries()) {
        if (index > 0 && index % 15 === 0) await new Promise((resolve) => setTimeout(resolve, 1100));
        anna.send({ ...sample, seq: index + 1 });
      }
      await expect.poll(() => anna.frames.filter((frame) => frame.type === 'error' && frame.code === 'forbidden').length).toBe(Object.keys(samples).length);
      await expect.poll(() => hostView(storyteller.frames)?.game.phase).toBe('lobby');
      storyteller.send({ type: 'random_selection', seq: 1 });
      storyteller.send({ type: 'deal', seq: 2 });
      storyteller.send({ type: 'start_game', seq: 3 });
      await expect.poll(() => publicOf(audience.frames)?.phase).toBe('night');
      // Each player sees only their own character; the audience sees none.
      await expect.poll(() => playerView(anna.frames)?.me.role).toBeTruthy();
      const game = hostView(storyteller.frames)!.game;
      const annaPid = playerView(anna.frames)!.me.pid;
      const bencePid = playerView(bence.frames)!.me.pid;
      expect(playerView(anna.frames)!.me.role?.id).toBe(game.players[annaPid]!.fakeRole ?? game.players[annaPid]!.role);
      for (const frames of [anna.frames, bence.frames, audience.frames]) {
        const seen = publicOf(frames)!;
        expect(seen.kind).not.toBe('host');
        expect(seen.seats.every((entry) => !('role' in entry) && !('alignment' in entry))).toBe(true);
        expect(JSON.stringify(seen)).not.toContain('"bluffs"');
      }
      expect(JSON.stringify(view(audience.frames))).not.toContain('"me"');
      expect(JSON.stringify(playerView(anna.frames)!.me)).not.toContain(bencePid);
      // A repeated sequence number is acknowledged once and not applied twice.
      storyteller.send({ type: 'broadcast', seq: 4, text: 'Hello town' });
      storyteller.send({ type: 'broadcast', seq: 4, text: 'Hello town' });
      await expect.poll(() => storyteller.frames.filter((frame) => frame.type === 'ack' && frame.seq === 4).length).toBe(2);
      await expect.poll(() => JSON.stringify(playerView(anna.frames)?.me.msgs ?? []).split('Hello town').length - 1).toBe(1);
      const room = bindings.ROOMS.getByName(host.code);
      const snapshot = await runInDurableObject(room, (_instance, state) => state.storage.sql.exec<{ data: string }>('SELECT data FROM snapshot WHERE id = 1').one().data);
      expect(JSON.parse(snapshot)).toMatchObject({ game: { phase: 'night' }, credentials: expect.arrayContaining([expect.objectContaining({ id: 'host', lastSeq: 4 })]) });
      for (const session of [host, ...players, watcher]) expect(snapshot).not.toContain(session.token);
      // Evicted and reconnected, the room continues where it was.
      storyteller.socket.close();
      await evictDurableObject(room);
      const returned = await connect(host);
      expect(hostView(returned.frames)?.game.phase).toBe('night');
      // A second connection for the same seat replaces the first one.
      const again = await connect(players[0]!);
      await expect.poll(() => anna.closed).toContain(4000);
      expect(playerView(again.frames)?.me.pid).toBe(annaPid);
      returned.socket.close(); again.socket.close();
    } finally {
      for (const entry of [storyteller, anna, bence, audience]) entry.socket.close();
    }
  }, 20_000);

  it('validates malformed messages, bounds scripts and enforces the per-socket message window', async () => {
    const host = await seat(await post('/api/rooms', { agentsAllowed: true }));
    const { send, frames, socket } = await connect(host);
    try {
      for (const input of [null, [], {}, { type: 'deal', seq: -1 }, { type: 'deal', seq: 1, extra: true }, { type: 'auth', token: '' }]) send(input);
      await expect.poll(() => frames.filter((f) => f.type === 'error' && f.code === 'bad_input').length).toBe(6);
      const scriptOf = (count: number) => ({
        name: 'Custom', author: '', almanac: '', bootlegger: [], travellers: [], fabled: [], missing: [], warnings: [], jinxes: [],
        markers: { first: {}, other: {} }, source: null,
        roles: Array.from({ length: count }, (_, index) => ({ ...BASE_ROLES[index % BASE_ROLES.length]!, id: `custom${index}` })),
      });
      send({ type: 'set_script', seq: 2, script: scriptOf(201) });
      await expect.poll(() => frames.find((f) => f.type === 'error' && f.seq === 2)).toMatchObject({ code: 'bad_input' });
      send({ type: 'set_script', seq: 3, script: scriptOf(12) });
      await expect.poll(() => hostView(frames)?.game.script?.roles.length).toBe(12);
      send({ type: 'set_script', seq: 4, script: null });
      socket.send('x'.repeat(270_000));
      await expect.poll(() => frames.some((f) => f.type === 'error' && f.code === 'too_large')).toBe(true);
      await expect.poll(() => hostView(frames)?.game.script).toBeNull();
      for (let index = 0; index < 24; index++) send({ type: 'ping', sentAt: index });
      await expect.poll(() => frames.some((frame) => frame.type === 'error' && frame.code === 'rate_limit')).toBe(true);
    } finally { socket.close(); }
  });

  it('refuses bad bodies, foreign origins, unknown rooms and wrong pairing codes', async () => {
    expect(await (await post('/api/rooms', { agentsAllowed: 'yes' })).json()).toEqual({ ok: false, code: 'bad_input' });
    expect(await (await post('/api/rooms/ZZZZ/join', { name: 'A', role: 'player' })).json()).toEqual({ ok: false, code: 'not_found' });
    expect(await (await post('/api/rooms/abcd/join', { name: 'A', role: 'player' })).json()).toMatchObject({ ok: false });
    expect((await SELF.fetch('http://localhost/api/health', { headers: { Origin: 'https://elsewhere.example' } })).status).toBe(403);
    const host = await seat(await post('/api/rooms', { agentsAllowed: false }));
    expect(await (await post(`/api/rooms/${host.code}/join`, { name: 'TV', role: 'tv', pairing: '123456' })).json()).toEqual({ ok: false, code: 'pair_invalid' });
    expect(await (await post(`/api/rooms/${host.code}/join`, { name: '\u0007bell', role: 'player' })).json()).toEqual({ ok: false, code: 'bad_input' });
  });

  it('holds 20 seats, 8 spectators and 4 TVs, refuses agents when they are off, and exports only after the game', async () => {
    const room = bindings.ROOMS.getByName('LZAD');
    const first = await room.initialize('LZAD', 'test-owner', { agentsAllowed: false }, null);
    if (!first.ok) throw Error('Could not create the room');
    const token = first.data.token;
    expect(await room.agentAction(token, 'agent:someone', { type: 'pair_tv', seq: 1 })).toMatchObject({ ok: false, code: 'forbidden' });
    const joined = await Promise.all(Array.from({ length: 20 }, (_, index) => room.join({ name: `Real Name ${index}`, role: 'player' }, null)));
    expect(joined.every((entry) => entry.ok)).toBe(true);
    expect(await room.join({ name: 'Extra', role: 'player' }, null)).toMatchObject({ ok: false, code: 'room_full' });
    expect(await room.join({ name: 'Agent', role: 'player' }, 'agent:someone')).toMatchObject({ ok: false, code: 'agents_disabled' });
    const spectators = await Promise.all(Array.from({ length: 8 }, () => room.join({ name: 'Watcher', role: 'spectator' }, null)));
    expect(spectators.every((entry) => entry.ok)).toBe(true);
    expect(await room.join({ name: 'Extra', role: 'spectator' }, null)).toMatchObject({ ok: false, code: 'viewer_full' });
    expect(await room.export(token)).toMatchObject({ ok: false });
    const pairing = await runInDurableObject(room, async (instance) => {
      const record = (instance as unknown as { load(): { pairing: { code: string } | null } }).load();
      return record.pairing?.code ?? null;
    });
    expect(pairing).toBeNull();
    const hostSocket = await connect({ code: 'LZAD', token, role: 'host' });
    hostSocket.send({ type: 'pair_tv', seq: 1 });
    await expect.poll(() => hostSocket.frames.find((frame) => frame.type === 'ack' && frame.seq === 1)).toBeDefined();
    const ack = hostSocket.frames.find((frame) => frame.type === 'ack' && frame.seq === 1) as { pairing?: string };
    expect(ack.pairing).toMatch(/^[0-9]{6}$/);
    const tvs = await Promise.all(Array.from({ length: 4 }, () => room.join({ name: 'TV', role: 'tv', pairing: ack.pairing }, null)));
    expect(tvs.every((entry) => entry.ok)).toBe(true);
    expect(await room.join({ name: 'TV', role: 'tv', pairing: ack.pairing }, null)).toMatchObject({ ok: false, code: 'viewer_full' });
    // At most 15 players take a character from the bag: the last five sit as Travellers.
    const seated = hostView(hostSocket.frames)!.game.seats;
    for (const [index, pid] of seated.slice(15).entries()) hostSocket.send({ type: 'toggle_traveller', seq: index + 2, pid });
    for (const [index, step] of (['random_selection', 'deal', 'start_game'] as const).entries()) hostSocket.send({ type: step, seq: index + 7 });
    await expect.poll(() => hostView(hostSocket.frames)?.game.phase).toBe('night');
    hostSocket.send({ type: 'declare_winner', seq: 10, side: 'good' });
    await expect.poll(() => hostView(hostSocket.frames)?.game.phase).toBe('over');
    const exported = await room.export(token);
    expect(exported).toMatchObject({ ok: true });
    expect(JSON.stringify(exported)).not.toContain('Real Name');
    expect(JSON.stringify(exported)).not.toContain(token);
    hostSocket.socket.close();
    // The lobby expiry alarm closes an idle room.
    const idle = bindings.ROOMS.getByName('WXYZ');
    await idle.initialize('WXYZ', 'test-owner', { agentsAllowed: false }, null);
    await runInDurableObject(idle, (instance) => {
      const target = instance as unknown as { load(): { expires: number }; persist(record: unknown): void };
      const record = target.load();
      record.expires = Date.now() - 1;
      target.persist(record);
    });
    await runDurableObjectAlarm(idle);
    expect(await idle.exists()).toMatchObject({ ok: false, code: 'not_found' });
  }, 15_000);
});
