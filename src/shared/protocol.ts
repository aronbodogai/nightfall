// Wire protocol between clients and the Room Durable Object. Every client message is validated with zod
// (NFR-REL-7); the server answers with codes and params, never sentences (NFR-L10N-2).
import { z } from 'zod';
import type { GameError } from './game';
import { intent, type Intent } from './intents';
import { roomView, type RoomView } from './views';

export const roomCode = z.string().regex(/^[A-HJ-NP-Z]{4}$/);
export const token = z.string().regex(/^[a-f0-9]{32}$/);
export const displayName = z.string().trim().min(1).max(24).regex(/^[^\p{Cc}\p{Cf}]+$/u);
export const pairingCode = z.string().regex(/^[0-9]{6}$/);
export const viewerRole = z.enum(['player', 'spectator', 'tv']);
export const createInput = z.strictObject({ agentsAllowed: z.boolean() });
export const joinInput = z.strictObject({ name: displayName, role: viewerRole, pairing: pairingCode.optional() });

// A whole script may be sent in one message (NFR-GAME-2: ≤ 256 KB).
export const MAX_MESSAGE = 262_144 + 1024;
export const clientMessage = z.union([
  z.strictObject({ type: z.literal('auth'), token }),
  z.strictObject({ type: z.literal('ping'), sentAt: z.number().finite() }),
  intent,
]);
export type ClientMessage = z.infer<typeof clientMessage>;
export type { Intent };

export const protocolErrors = [
  'bad_input', 'not_found', 'forbidden', 'rate_limit', 'viewer_full', 'pair_invalid', 'room_limit', 'offline', 'internal',
  'conflict', 'export_unavailable', 'unauthorized', 'too_large',
] as const;
export const gameErrors = [
  'game_started', 'not_started', 'game_over', 'room_full', 'agents_disabled', 'unknown_player', 'bad_role', 'bad_selection',
  'too_many_bag', 'not_dealt', 'traveller_role', 'not_night', 'not_day', 'bad_step', 'no_prompt', 'bad_targets', 'vote_open',
  'no_vote', 'refused', 'no_request', 'not_pending', 'seats_full',
] as const satisfies readonly GameError[];
export const errors = z.enum([...gameErrors, ...protocolErrors]);
export type ErrorCode = z.infer<typeof errors>;

export const sessionSchema = z.strictObject({ code: roomCode, token, role: z.enum(['host', 'player', 'spectator', 'tv']) });
export type Session = z.infer<typeof sessionSchema>;

export const seatView = z.strictObject({ view: roomView, serverNow: z.number(), lastSeq: z.number().int().nonnegative() });
export const intentReply = z.strictObject({ pairing: pairingCode.optional() });

export type ServerMessage =
  | { type: 'view'; view: RoomView; serverNow: number; lastSeq: number }
  | { type: 'pong'; sentAt: number; serverNow: number }
  | { type: 'ack'; seq: number; pairing?: string }
  | { type: 'error'; code: ErrorCode; seq?: number }
  | { type: 'closed'; reason: 'kicked' | 'replaced' | 'ended' };
