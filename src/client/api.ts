// The few HTTP calls: create a room, join one, check a code, export a replay.
import type { ErrorCode, Session } from '../shared/protocol';

type Reply<T> = { ok: true; data: T } | { ok: false; code: ErrorCode };

async function call<T>(path: string, init?: RequestInit): Promise<Reply<T>> {
  try {
    const response = await fetch(path, { ...init, headers: { 'Content-Type': 'application/json', ...init?.headers } });
    return await response.json() as Reply<T>;
  } catch {
    return { ok: false, code: 'offline' };
  }
}

export const createRoom = (agentsAllowed: boolean) => call<Session>('/api/rooms', { method: 'POST', body: JSON.stringify({ agentsAllowed }) });
export const joinRoom = (code: string, name: string, role: 'player' | 'spectator' | 'tv', pairing?: string) =>
  call<Session>(`/api/rooms/${code}/join`, { method: 'POST', body: JSON.stringify({ name, role, ...(pairing ? { pairing } : {}) }) });
export const exportReplay = (code: string, token: string) => call<unknown>(`/api/rooms/${code}/export`, { headers: { Authorization: `Bearer ${token}` } });
