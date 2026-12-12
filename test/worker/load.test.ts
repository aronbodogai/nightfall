import { env, runInDurableObject, SELF } from 'cloudflare:test';
import { expect, it } from 'vitest';
import type { ServerMessage, Session } from '../../src/shared/protocol';
import type { RoomView } from '../../src/shared/views';
import type { Env } from '../../src/worker/env';

type Check = (view: RoomView) => boolean;
const phase = (name: string): Check => v => (v.kind === 'host' ? v.game : v).phase === name;

async function setup(index: number, sockets: WebSocket[]) {
  // Model distinct clients so join limits still apply per device.
  const headers = (id: number) => ({ 'CF-Connecting-IP': `192.0.2.${index * 33 + id + 1}` });
  async function post(id: number, path: string, body: object) {
    const response = await SELF.fetch(`http://localhost/api/rooms${path}`, {
      method: 'POST', headers: { ...headers(id), 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    expect(response.status).toBe(200);
    return (await response.json() as { data: Session }).data;
  }
  const owner = await post(0, '', { agentsAllowed: false });
  async function connect(id: number, session: Session) {
    const response = await SELF.fetch(`http://localhost/api/rooms/${owner.code}/socket`, {
      headers: { ...headers(id), Upgrade: 'websocket' },
    });
    expect(response.status).toBe(101);
    const socket = response.webSocket!;
    sockets.push(socket);
    socket.accept();
    function wait<T>(match: (frame: ServerMessage) => T | undefined): Promise<T> {
      return new Promise((resolve, reject) => {
        function receive(event: MessageEvent) {
          const frame = JSON.parse(event.data as string) as ServerMessage;
          const result = match(frame);
          if (frame.type === 'error') reject(new Error(`${id}: ${frame.code}`));
          else if (result !== undefined) resolve(result);
          else return;
          socket.removeEventListener('message', receive);
        }
        socket.addEventListener('message', receive);
      });
    }
    const view = (check: Check) => wait(f => f.type === 'view' && check(f.view) ? f.view : undefined);
    const ready = view(phase('lobby'));
    socket.send(JSON.stringify({ type: 'auth', token: session.token }));
    await ready;
    let seq = 0;
    function send(action: object) {
      seq++;
      const ack = wait(f => f.type === 'ack' && f.seq === seq ? f : undefined);
      socket.send(JSON.stringify({ ...action, seq }));
      return ack;
    }
    return { view, send };
  }
  const host = await connect(0, owner);
  const { pairing } = await host.send({ type: 'pair_tv' });
  const seated = host.view(v => v.kind === 'host' && v.game.seats.length === 20);
  const clients = [host];
  for (let id = 1; id <= 32; id++) {
    const role = id <= 20 ? 'player' : id <= 28 ? 'spectator' : 'tv';
    const session = await post(id, `/${owner.code}/join`, { name: `Guest ${id}`, role, pairing: role === 'tv' ? pairing : undefined });
    clients.push(await connect(id, session));
  }
  const lobby = await seated;
  if (lobby.kind !== 'host') throw new Error('Missing host');
  const seats = lobby.game.seats;
  for (const pid of seats.slice(15)) await host.send({ type: 'toggle_traveller', pid });
  await host.send({ type: 'random_selection' });
  const dealt = host.view(v => v.kind === 'host' && v.game.dealt);
  await host.send({ type: 'deal' });
  const deal = await dealt;
  if (deal.kind !== 'host') throw new Error('Missing deal');
  const [nominator, nominee] = seats.slice(0, 15).filter(pid => deal.game.players[pid]?.role !== 'hothead');
  const samples: number[] = [];
  async function action(payload: object, check: Check, sender = 0) {
    const views = clients.map(c => c.view(check));
    const start = Date.now();
    await Promise.all([...views, clients[sender]!.send(payload)]);
    samples.push(Date.now() - start);
  }
  async function storage() {
    const room = (env as unknown as Env).ROOMS.getByName(owner.code);
    return runInDurableObject(room, (_, state) => state.storage.sql.exec<{ snapshot: number; events: number; rows: number }>(`
      SELECT (SELECT length(CAST(data AS BLOB)) FROM snapshot WHERE id=1) AS snapshot,
             sum(length(CAST(data AS BLOB))) AS events, count(*) AS rows FROM events`).one());
  }
  return { action, host, nominator, nominee, storage, samples };
}

it.each([1, 5])('plays %i full room(s) in lockstep', async count => {
  const sockets: WebSocket[] = [];
  try {
    const rooms = await Promise.all(Array.from({ length: count }, (_, i) => setup(i, sockets)));
    expect(sockets).toHaveLength(33 * count);
    const all = (fn: (r: typeof rooms[number]) => Promise<unknown>) => Promise.all(rooms.map(fn));
    const started = Date.now();
    await all(r => r.action({ type: 'start_game' }, phase('night')));
    for (let day = 1; day <= 3; day++) {
      await all(r => r.host.send({ type: 'private_message', pid: r.nominator, text: 'You learn that one neighbour is evil.' }));
      await all(r => r.action({ type: 'start_day' }, phase('day')));
      await all(r => r.action({ type: 'toggle_noms' }, v => (v.kind === 'host' ? v.game : v).nomsOpen));
      await all(r => r.action({ type: 'open_vote', nominator: r.nominator, nominee: r.nominee }, v => !!(v.kind === 'host' ? v.game : v).vote));
      for (let id = 1; id <= 20; id++) {
        await all(r => r.action({ type: 'vote', yes: id % 3 === 0 }, v =>
          Object.keys(v.kind === 'host' ? v.game.vote?.votes ?? {} : v.vote?.raised ?? {}).length === id, id));
      }
      await all(r => r.action({ type: 'close_vote' }, v => !(v.kind === 'host' ? v.game : v).vote));
      if (day < 3) {
        await all(r => r.action({ type: 'end_day', mode: 'none' }, phase('night')));
        await new Promise(resolve => setTimeout(resolve, 1050)); // respect host message window
      }
    }
    await all(r => r.action({ type: 'declare_winner', side: 'good' }, phase('over')));
    function stats(values: number[]) {
      const sorted = [...values].sort((a, b) => a - b);
      const rank = (q: number) => sorted[Math.ceil(q * sorted.length) - 1];
      return { n: values.length, p50: rank(.5), p95: rank(.95), max: rank(1) };
    }
    console.log('LOAD', JSON.stringify({ started, count, pooled: stats(rooms.flatMap(r => r.samples)) }));
    await all(async r => {
      const size = await r.storage();
      const total = size.snapshot + size.events;
      console.log('ROOM', JSON.stringify({ ...stats(r.samples), ...size, total, ms: r.samples }));
      expect(size.rows).toBeGreaterThanOrEqual(r.samples.length);
      expect(total).toBeLessThanOrEqual(1_000_000);
    });
  } finally {
    await Promise.all(sockets.map(socket => new Promise<void>(resolve => {
      if (socket.readyState === WebSocket.CLOSED) return resolve();
      socket.addEventListener('close', () => resolve(), { once: true });
      socket.close();
    })));
  }
}, 90_000);
