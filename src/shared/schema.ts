// Shared data shapes: characters, scripts and translatable messages. The zod schemas validate
// anything a client sends (NFR-GAME-2); the TypeScript types are inferred from them.
import { z } from 'zod';

export const teams = ['townsfolk', 'outsider', 'minion', 'demon', 'traveller', 'fabled', 'loric'] as const;
export const team = z.enum(teams);
export type Team = z.infer<typeof team>;

export const roleId = z.string().regex(/^[a-z0-9]{1,40}$/);
const text = (max: number) => z.string().max(max);
const httpUrl = z.string().max(500).regex(/^https?:\/\/[^\s"'<>]+$/);

export const infoKinds = ['archivist', 'twin', 'census', 'cartographer', 'oracle', 'tracker', 'gravedigger', 'whisperer'] as const;
export const nightDef = z.strictObject({
  order: z.number().finite().min(-10).max(100_000),
  choose: z.number().int().min(0).max(4).optional(),
  upTo: z.number().int().min(0).max(4).optional(),
  notSelf: z.boolean().optional(),
  effect: z.enum(['kill', 'protect', 'curse']).optional(),
  info: z.enum(infoKinds).optional(),
  reminder: text(600).optional(),
});
export type NightDef = z.infer<typeof nightDef>;

export const role = z.strictObject({
  id: roleId,
  name: text(60),
  team,
  ability: text(600),
  icon: text(8),
  image: z.array(httpUrl).max(4),
  imported: z.boolean(),
  setup: z.boolean().optional(),
  reminders: z.array(text(60)).max(20).optional(),
  remindersGlobal: z.array(text(60)).max(20).optional(),
  first: nightDef.optional(),
  other: nightDef.optional(),
});
export type Role = z.infer<typeof role>;

export const jinx = z.strictObject({ a: roleId, b: roleId, aName: text(60), bName: text(60), reason: text(600) });
export type Jinx = z.infer<typeof jinx>;

export const scriptWarnings = ['too_many', 'custom_reuses_id', 'unknown_team'] as const;
const markers = z.partialRecord(z.enum(['dusk', 'minioninfo', 'demoninfo', 'dawn']), z.number().finite().max(100_000));
export const script = z.strictObject({
  name: text(100),
  author: text(100),
  almanac: z.union([z.literal(''), httpUrl]),
  bootlegger: z.array(text(600)).max(20),
  roles: z.array(role).max(200),
  travellers: z.array(role).max(50),
  fabled: z.array(role).max(50),
  missing: z.array(text(60)).max(200),
  warnings: z.array(z.strictObject({ code: z.enum(scriptWarnings), name: text(60) })).max(20),
  jinxes: z.array(jinx).max(300),
  markers: z.strictObject({ first: markers, other: markers }),
  source: z.strictObject({ label: text(200), url: z.union([z.literal(''), httpUrl]) }).nullable(),
}).refine((value) => value.roles.length + value.travellers.length + value.fabled.length <= 200, { message: 'too_many' });
export type Script = z.infer<typeof script>;

// Translatable messages: the server sends a catalog key and params; every device renders them in its
// own language. Plain strings are text the Storyteller typed, shown as written.
export type RoleRef = { role: string; n: string; i: boolean };
export type AbilityRef = { ability: string; n: string; i: boolean };
export type TeamRef = { team: Team };
export type MsgNode = { k: string; v?: Record<string, Param> };
export type Param = string | number | RoleRef | AbilityRef | TeamRef | MsgNode | Param[];
export type Msg = string | MsgNode | Msg[];

export const roleRef = z.strictObject({ role: z.string().max(40), n: z.string().max(60), i: z.boolean() });
const abilityRef = z.strictObject({ ability: z.string().max(40), n: z.string().max(600), i: z.boolean() });
export const param: z.ZodType<Param> = z.lazy(() => z.union([
  z.string().max(2000), z.number(), roleRef, abilityRef, z.strictObject({ team }), msgNode, z.array(param).max(40),
]));
export const msgNode: z.ZodType<MsgNode> = z.lazy(() => z.strictObject({ k: z.string().max(80), v: z.record(z.string().max(20), param).optional() }));
export const msg: z.ZodType<Msg> = z.lazy(() => z.union([z.string().max(2000), msgNode, z.array(msg).max(40)]));

export type SetupCounts = [number, number, number, number];
