import { env } from 'cloudflare:workers';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { expect, it, vi } from 'vitest';
import { sessionSchema } from '../../src/shared/protocol';
import type { Env } from '../../src/worker/env';
import { handleMcp, resourceMetadata, viewReply } from '../../src/worker/mcp';

type Structured = { data: unknown; code: string; message: string };

it('validates an Access assertion and sends only seat projections through tools', async () => {
  const team = 'https://access.example.test';
  const audience = 'test-application-audience';
  const settings = { ...env, LOCAL_DEV: '', MCP_DEV_LOGIN: '', CF_ACCESS_TEAM_URL: team, CF_ACCESS_AUD: audience } as Env;
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwk = { ...await exportJWK(publicKey), kid: 'test-public-key', use: 'sig', alg: 'RS256' };
  const sign = (subject: string, aud = audience) => new SignJWT({})
    .setProtectedHeader({ alg: 'RS256', kid: jwk.kid })
    .setIssuer(team).setAudience(aud).setSubject(subject).setExpirationTime('5m').sign(privateKey);
  const keyFetch = vi.fn(async (url: string) => {
    expect(url).toBe(`${team}/cdn-cgi/access/certs`);
    return Response.json({ keys: [jwk] });
  });
  vi.stubGlobal('fetch', keyFetch);
  function send(assertion: string, method: string, params?: unknown) {
    return handleMcp(new Request('https://game.example.test/mcp', {
      method: 'POST', headers: { 'Cf-Access-Jwt-Assertion': assertion, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    }), settings);
  }
  try {
    const storyteller = await sign('storyteller-subject');
    expect((await send(await sign('someone', 'wrong-audience'), 'tools/list')).status).toBe(401);
    const metadata = resourceMetadata(new Request('https://game.example.test/.well-known/oauth-protected-resource/mcp'), settings);
    expect(await metadata.json()).toMatchObject({ resource: 'https://game.example.test/mcp', authorization_servers: ['https://game.example.test'] });
    const list = await (await send(storyteller, 'tools/list')).json<{ result: { tools: { name: string; inputSchema: { additionalProperties?: boolean } }[] } }>();
    const names = list.result.tools.map((tool) => tool.name);
    for (const name of ['read_rules', 'create_room', 'join_room', 'read_view', 'wait_for_change', 'start_game', 'nominate', 'vote', 'answer', 'end_day']) expect(names).toContain(name);
    expect(list.result.tools.every((tool) => tool.inputSchema.additionalProperties === false)).toBe(true);
    const tool = async (name: string, args: unknown, auth = storyteller, locale = 'en') => {
      const response = await send(auth, 'tools/call', { name, arguments: args, _meta: { locale } });
      return (await response.json<{ result: { structuredContent: Structured } }>()).result.structuredContent;
    };
    const rules = await tool('read_rules', { language: 'hu' });
    expect(JSON.stringify(rules.data)).toMatch(/mesélő/i);
    const created = await tool('create_room', { agentsAllowed: true });
    expect(created).toMatchObject({ code: 'ok' });
    const host = sessionSchema.parse(created.data);
    // Another principal cannot use the Storyteller's token.
    expect(await tool('read_view', { code: host.code, token: host.token }, await sign('other-subject'))).toMatchObject({ code: 'forbidden' });
    const seats = [];
    for (const name of ['Ada', 'Bo', 'Cy', 'Di', 'Ed']) {
      const subject = await sign(`player-${name}`);
      const joined = await tool('join_room', { code: host.code, name, role: 'player' }, subject);
      expect(joined).toMatchObject({ code: 'ok' });
      seats.push({ session: sessionSchema.parse(joined.data), subject });
    }
    const credential = { code: host.code, token: host.token };
    expect(await tool('random_selection', { ...credential, seq: 1 })).toMatchObject({ code: 'ok' });
    expect(await tool('deal', { ...credential, seq: 2 })).toMatchObject({ code: 'ok' });
    const before = await tool('read_view', credential);
    const version = (before.data as { view: { version: string } }).view.version;
    const wait = tool('wait_for_change', { ...credential, after: version });
    expect(await tool('start_game', { ...credential, seq: 3 })).toMatchObject({ code: 'ok' });
    // The room still has the view read_view sent, so the wait answers with only the changed fields.
    expect((await wait).data).toMatchObject({ changes: { game: { phase: 'night' } } });
    // A player's view holds their own character and nobody else's.
    const ada = seats[0]!;
    const seen = await tool('read_view', { code: host.code, token: ada.session.token, language: 'hu' }, ada.subject);
    const data = seen.data as { view: { kind: string; me: { role: { id: string } | null }; seats: object[] }; rendered: { character: string | null } };
    expect(data.view.kind).toBe('player');
    expect(data.view.me.role).toBeTruthy();
    expect(data.rendered.character).toBeTruthy();
    expect(data.view.seats.every((entry) => !('role' in entry))).toBe(true);
    // A wait that ends with nothing new sends only the version; a change comes without the script.
    const snapshot = seen.data as Parameters<typeof viewReply>[0];
    const after = snapshot.view.version;
    expect(viewReply(snapshot, after, 'en')).toEqual({ unchanged: true, version: after, serverNow: snapshot.serverNow, lastSeq: snapshot.lastSeq });
    const changed = viewReply(snapshot, 'older-version', 'en') as { view: object; rendered: object };
    expect('script' in changed.view).toBe(false);
    expect(changed.rendered).toBeTruthy();
    expect('script' in (viewReply(snapshot, undefined, 'en') as { view: object }).view).toBe(true);
    // With the view this seat saw last, a change sends only the changed fields; a grown list sends its new entries.
    type Loose = Record<string, unknown> & { me: Record<string, unknown> & { msgs: unknown[] } };
    const last = snapshot.view as unknown as Loose;
    const next = { ...last, version: 'next-version', announce: { k: 'dayN', p: { n: 9 } }, me: { ...last.me, msgs: [...last.me.msgs, { at: 1, text: { k: 'nomsNotOpen' } }] } };
    const delta = viewReply({ ...snapshot, view: next as never, previous: snapshot.view }, after, 'en') as unknown as { changes: Loose & { me: Record<string, unknown> }; rendered: Record<string, unknown>; version: string };
    expect(delta.version).toBe('next-version');
    expect(Object.keys(delta.changes).sort()).toEqual(['announce', 'me']);
    expect(delta.changes.me).toEqual({ msgsAdded: [{ at: 1, text: { k: 'nomsNotOpen' } }] });
    expect(delta.rendered.inboxAdded).toHaveLength(1);
    expect('character' in delta.rendered).toBe(false);
    // Players cannot send Storyteller intents, and unknown fields are refused.
    expect(await tool('declare_winner', { code: host.code, token: ada.session.token, seq: 1, side: 'evil' }, ada.subject)).toMatchObject({ code: 'forbidden' });
    expect(await tool('nominate', { code: host.code, token: ada.session.token, seq: 2, target: 'p2', extra: 1 }, ada.subject)).toMatchObject({ code: 'bad_input' });
    expect(keyFetch).toHaveBeenCalledTimes(1);
  } finally { vi.unstubAllGlobals(); }
});

it('allows the local development login only when both local flags are set', async () => {
  const noLogin = await handleMcp(new Request('http://localhost/mcp', { method: 'POST' }), { ...env, LOCAL_DEV: '', MCP_DEV_LOGIN: '' } as Env);
  expect(noLogin.headers.get('WWW-Authenticate')).toContain('resource_metadata');
  const request = () => new Request('http://localhost/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }) });
  expect((await handleMcp(request(), { ...env, LOCAL_DEV: '1', MCP_DEV_LOGIN: '1' } as Env)).status).toBe(200);
  expect((await handleMcp(request(), { ...env, LOCAL_DEV: '', MCP_DEV_LOGIN: '1' } as Env)).status).toBe(401);
  expect((await handleMcp(request(), { ...env, LOCAL_DEV: '1', MCP_DEV_LOGIN: '' } as Env)).status).toBe(401);
});
