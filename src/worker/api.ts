import type { z } from 'zod';
import { GAME_LIMIT, LOBBY_LIMIT } from '../shared/game';
import type { createInput, ErrorCode, joinInput } from '../shared/protocol';
import type { Env } from './env';
import { makeCode } from './identity';

export async function readJson(request: Request, limit = 8192) {
  try {
    const reader = request.body?.getReader();
    if (!reader) return undefined;
    const decoder = new TextDecoder();
    let size = 0;
    let body = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel();
        return undefined;
      }
      body += decoder.decode(value, { stream: true });
    }
    return JSON.parse(body + decoder.decode()) as unknown;
  } catch {
    return undefined;
  }
}

export function json(data: unknown, status = 200, headers?: HeadersInit) {
  const response = Response.json(data, { status, headers });
  response.headers.set('Cache-Control', 'no-store');
  response.headers.set('X-Content-Type-Options', 'nosniff');
  return response;
}

const statuses: Partial<Record<ErrorCode, number>> = {
  not_found: 404, forbidden: 403, unauthorized: 401, rate_limit: 429, room_limit: 429, internal: 500,
};

export function respond(result: { ok: true; data: unknown } | { ok: false; code: ErrorCode }) {
  return json(result, result.ok ? 200 : statuses[result.code] ?? 400);
}

export async function createRoom(env: Env, owner: string, input: z.infer<typeof createInput>, principal: string | null) {
  const directory = env.DIRECTORY.getByName(owner);
  if (!await directory.consume('create')) return { ok: false as const, code: 'rate_limit' as const };
  for (let attempt = 0; attempt < 6; attempt++) {
    const code = makeCode();
    if (!await directory.reserve(code, Date.now() + LOBBY_LIMIT + GAME_LIMIT, 3)) return { ok: false as const, code: 'room_limit' as const };
    let initialized = false;
    try {
      const result = await env.ROOMS.getByName(code).initialize(code, owner, input, principal);
      if (result.ok) {
        initialized = true;
        if (env.LOCAL_DEV === '1') await env.DIRECTORY.getByName('local-health').reserve(code, Date.now() + 30 * 60 * 60 * 1000, null);
        return result;
      }
      if (result.code !== 'conflict') return result;
    } finally {
      if (!initialized) await directory.remove(code);
    }
  }
  return { ok: false as const, code: 'internal' as const };
}

export async function joinRoom(env: Env, owner: string, code: string, input: z.infer<typeof joinInput>, principal: string | null) {
  if (!await env.DIRECTORY.getByName(owner).consume('join')) return { ok: false as const, code: 'rate_limit' as const };
  return env.ROOMS.getByName(code).join(input, principal);
}
