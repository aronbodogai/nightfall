import { createInput, joinInput, roomCode, token } from '../shared/protocol';
import { createRoom, joinRoom, json, readJson, respond } from './api';
import type { Env } from './env';
import { fingerprint } from './identity';
import { handleMcp, resourceMetadata } from './mcp';

export { Directory } from './directory';
export { Room } from './room';

export default {
  async fetch(request: Request, env: Env) {
    const url = new URL(request.url);
    const { pathname } = url;
    if (pathname === '/mcp') return handleMcp(request, env);
    if (pathname === '/.well-known/oauth-protected-resource/mcp' || pathname === '/.well-known/oauth-protected-resource') return resourceMetadata(request, env);
    if (!pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    try {
      const origin = request.headers.get('Origin');
      if (origin && origin !== url.origin && origin !== env.PUBLIC_ORIGIN) return respond({ ok: false, code: 'forbidden' });
      if (pathname === '/api/health' && request.method === 'GET' && env.LOCAL_DEV === '1') {
        const known = await env.DIRECTORY.getByName('local-health').list();
        const rooms = await Promise.all(known.map(({ code }) => env.ROOMS.getByName(code).diagnostics()));
        return json({ rooms: rooms.filter(Boolean), time: Date.now() });
      }
      const owner = `ip:${await fingerprint(request.headers.get('CF-Connecting-IP') ?? 'local')}`;
      if (pathname === '/api/rooms' && request.method === 'POST') {
        const input = createInput.safeParse(await readJson(request));
        return input.success ? respond(await createRoom(env, owner, input.data, null)) : respond({ ok: false, code: 'bad_input' });
      }
      const [, rawCode, operation] = /^\/api\/rooms\/([^/]+)\/(join|socket|export|exists)$/.exec(pathname) ?? [];
      const code = roomCode.safeParse(rawCode?.toUpperCase());
      if (!code.success) return respond({ ok: false, code: 'not_found' });
      if (operation === 'exists' && request.method === 'GET') return respond(await env.ROOMS.getByName(code.data).exists());
      if (operation === 'join' && request.method === 'POST') {
        const input = joinInput.safeParse(await readJson(request));
        return input.success ? respond(await joinRoom(env, owner, code.data, input.data, null)) : respond({ ok: false, code: 'bad_input' });
      }
      if (operation === 'socket' && request.method === 'GET') {
        if (!await env.DIRECTORY.getByName(owner).consume('socket')) return respond({ ok: false, code: 'rate_limit' });
        return env.ROOMS.getByName(code.data).fetch(request);
      }
      if (operation === 'export' && request.method === 'GET') {
        const secret = token.safeParse(request.headers.get('Authorization')?.match(/^Bearer (.+)$/)?.[1]);
        return secret.success ? respond(await env.ROOMS.getByName(code.data).export(secret.data)) : respond({ ok: false, code: 'unauthorized' });
      }
      return respond({ ok: false, code: 'not_found' });
    } catch {
      console.error(JSON.stringify({ event: 'error', error: 'internal' }));
      return respond({ ok: false, code: 'internal' });
    }
  },
} satisfies ExportedHandler<Env>;
