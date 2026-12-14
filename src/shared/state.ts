// Game state shapes, as zod schemas so the Storyteller's view (which is the whole state) can be
// validated on the way out of /mcp (NFR-MCP-5). The engine uses the inferred types.
import { z } from 'zod';
import { msg, role, roleId, roleRef, script } from './schema';

export const pid = z.string().regex(/^p[0-9]{1,3}$/);
export const alignment = z.enum(['good', 'evil']);
export const playerKind = z.enum(['human', 'agent']);

export const prompt = z.strictObject({
  id: z.number().int(),
  step: z.string(),
  role: msg,
  ability: msg,
  min: z.number().int(),
  max: z.number().int(),
  notSelf: z.boolean(),
});
export type Prompt = z.infer<typeof prompt>;

const timed = z.strictObject({ text: msg, ts: z.number() });
export const evilInfo = z.strictObject({
  demon: z.array(z.string()).optional(),
  minions: z.array(z.string()).optional(),
  // Role references, shown in the reader's language.
  bluffs: z.array(roleRef).optional(),
});

export const playerState = z.strictObject({
  pid,
  name: z.string(),
  kind: playerKind,
  late: z.boolean(),
  left: z.boolean(),
  role: roleId.nullable(),
  fakeRole: roleId.nullable(),
  alignment: alignment.nullable(),
  alive: z.boolean(),
  ghostVote: z.boolean(),
  cursed: z.boolean(),
  protected: z.boolean(),
  drunk: z.boolean(),
  poisoned: z.boolean(),
  exiled: z.boolean(),
  sentinelUsed: z.boolean(),
  luckyUsed: z.boolean(),
  duelUsed: z.boolean(),
  hollowUsed: z.boolean(),
  nominated: z.boolean(),
  wasNominated: z.boolean(),
  reminders: z.array(z.string()),
  msgs: z.array(timed),
  prompt: prompt.nullable(),
  evilInfo: evilInfo.nullable(),
});
export type PlayerState = z.infer<typeof playerState>;

export const step = z.strictObject({
  key: z.string(),
  kind: z.enum(['minion_info', 'demon_info', 'role', 'dawn']),
  order: z.number(),
  pid: pid.optional(),
  roleId: roleId.optional(),
  choice: z.array(pid),
  status: z.enum(['pending', 'prompted', 'answered']),
  sent: z.string(),
  chooseN: z.number().int().nullable(),
  sug: msg.nullable(),
  sugFor: z.string().nullable(),
});
export type Step = z.infer<typeof step>;

export const vote = z.strictObject({
  kind: z.enum(['execute', 'exile']),
  nominator: pid.nullable(),
  nominee: pid,
  votes: z.record(z.string(), z.boolean()),
  open: z.boolean(),
});
export type Vote = z.infer<typeof vote>;

export const request = z.strictObject({ id: z.number().int(), kind: z.enum(['nominate', 'exile', 'duel']), pid, target: pid, ts: z.number() });
export type Request = z.infer<typeof request>;

export const nomination = z.strictObject({ nominator: pid.nullable(), nominee: pid, votes: z.number().int(), voters: z.array(z.string()) });
export const dawn = z.strictObject({
  deaths: z.array(pid),
  notes: z.array(msg),
  used: z.array(z.strictObject({ pid, flag: z.enum(['sentinelUsed', 'luckyUsed']) })),
  sentinel: z.boolean(),
});
export type Dawn = z.infer<typeof dawn>;
export const logEntry = z.strictObject({ text: msg, ts: z.number(), phase: z.string() });

export const winner = z.enum(['good', 'evil', 'none']);
export const phase = z.enum(['lobby', 'night', 'day', 'over']);

export const gameState = z.strictObject({
  v: z.literal(2),
  revision: z.number().int(),
  rng: z.number().int(),
  phase,
  locked: z.boolean(),
  day: z.number().int(),
  night: z.number().int(),
  agentsAllowed: z.boolean(),
  startedAt: z.number().nullable(),
  seats: z.array(pid),
  players: z.record(z.string(), playerState),
  nextPid: z.number().int(),
  selection: z.array(roleId),
  dealt: z.boolean(),
  bluffs: z.array(roleId),
  steps: z.array(step),
  stepIdx: z.number().int(),
  nominations: z.array(nomination),
  vote: vote.nullable(),
  block: z.strictObject({ pid, votes: z.number().int() }).nullable(),
  highest: z.number().int(),
  nomsOpen: z.boolean(),
  requests: z.array(request),
  requestSeq: z.number().int(),
  executedToday: pid.nullable(),
  lastExecuted: pid.nullable(),
  debtorNight: z.boolean(),
  dawn: dawn.nullable(),
  winner: winner.nullable(),
  log: z.array(logEntry),
  announce: msg,
  promptSeq: z.number().int(),
  script: script.nullable(),
  ghostVotes: z.boolean(),
  travellerPids: z.array(pid),
  pending: z.array(pid),
  fabledOn: z.array(roleId),
  exiledToday: z.array(pid),
});
export type Game = z.infer<typeof gameState>;
export { role };
