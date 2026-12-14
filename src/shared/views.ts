// What each viewer receives, as zod schemas: the projection builds these shapes and /mcp validates
// its outputs against them (NFR-MCP-5). Anything not in a viewer's shape never leaves the server for
// that viewer (NFR-SEC-1).
import { z } from 'zod';
import { jinx, msg, role, roleId } from './schema';
import { evilInfo, gameState, pid, playerKind, prompt } from './state';

const count = z.number().int().nonnegative();
const name = z.string().max(40);

export const publicSeat = z.strictObject({
  pid,
  name,
  kind: playerKind,
  seat: count,
  alive: z.boolean(),
  ghostVote: z.boolean(),
  canVote: z.boolean(),
  // A Traveller's character is announced to everyone; their alignment is not.
  traveller: z.boolean(),
  travellerRole: roleId.nullable(),
  exiled: z.boolean(),
  online: z.boolean(),
  left: z.boolean(),
});

export const publicScript = z.strictObject({
  name: z.string().max(100),
  author: z.string().max(100),
  almanac: z.string().max(500),
  builtin: z.boolean(),
  roles: z.array(role),
  travellers: z.array(role),
  // Only Fabled and Loric the Storyteller has put in play.
  fabled: z.array(role),
  bootlegger: z.array(z.string().max(600)),
  jinxes: z.array(jinx),
});

export const publicView = z.strictObject({
  version: z.string(),
  phase: z.enum(['lobby', 'night', 'day', 'over']),
  day: count,
  night: count,
  winner: z.enum(['good', 'evil', 'none']).nullable(),
  announce: msg,
  agentsAllowed: z.boolean(),
  ghostVotes: z.boolean(),
  nomsOpen: z.boolean(),
  storytellerOnline: z.boolean(),
  seats: z.array(publicSeat),
  waiting: z.array(z.strictObject({ pid, name, kind: playerKind, online: z.boolean() })),
  setup: z.tuple([count, count, count, count]),
  threshold: count,
  exileThreshold: count,
  nominations: z.array(z.strictObject({ nominator: pid.nullable(), nominee: pid, votes: count, voters: z.array(name) })),
  // Hands are raised at the table, so everyone sees them live. `hands` counts raised hands; the
  // Storyteller announces the weighted total when the vote closes.
  vote: z.strictObject({
    kind: z.enum(['execute', 'exile']),
    nominator: pid.nullable(),
    nominee: pid,
    open: z.boolean(),
    hands: count,
    need: count,
    raised: z.record(z.string(), z.boolean()),
    eligible: z.array(pid),
  }).nullable(),
  block: z.strictObject({ pid, votes: count }).nullable(),
  exiledToday: z.array(pid),
  script: publicScript,
  reveal: z.array(z.strictObject({ pid, name, role: roleId.nullable(), evil: z.boolean(), thought: roleId.nullable() })).nullable(),
});
export type PublicView = z.infer<typeof publicView>;

export const playerMe = z.strictObject({
  pid,
  name,
  seated: z.boolean(),
  left: z.boolean(),
  alive: z.boolean(),
  ghostVote: z.boolean(),
  canVote: z.boolean(),
  myVote: z.boolean().nullable(),
  traveller: z.boolean(),
  // The character this player believes they are (a Sleepwalker sees their false character).
  role: role.nullable(),
  evil: z.boolean().nullable(),
  evilInfo: evilInfo.nullable(),
  canNominate: z.boolean(),
  canDuel: z.boolean(),
  nominatable: z.array(pid),
  exilable: z.array(pid),
  request: z.strictObject({ kind: z.enum(['nominate', 'exile', 'duel']), target: pid }).nullable(),
  prompt: prompt.nullable(),
  msgs: z.array(z.strictObject({ text: msg, ts: z.number() })),
});

export const playerView = publicView.extend({ kind: z.literal('player'), me: playerMe });
export const audienceView = publicView.extend({ kind: z.literal('audience') });
export const hostView = z.strictObject({
  kind: z.literal('host'),
  version: z.string(),
  game: gameState.omit({ rng: true }),
  online: z.array(pid),
  derived: z.strictObject({
    threshold: count,
    exileThreshold: count,
    setup: z.tuple([count, count, count, count]),
    bagPlayers: count,
    voteYes: count,
    voteNeed: count,
    voteWaiting: z.array(pid),
    // usual: how many players the character normally picks, before any Storyteller override.
    steps: z.array(z.strictObject({ key: z.string(), choose: count, max: count, usual: count, notes: z.array(msg) })),
    canStart: z.boolean(),
  }),
});
export const roomView = z.discriminatedUnion('kind', [hostView, playerView, audienceView]);
export type PlayerView = z.infer<typeof playerView>;
export type AudienceView = z.infer<typeof audienceView>;
export type HostView = z.infer<typeof hostView>;
export type RoomView = z.infer<typeof roomView>;
