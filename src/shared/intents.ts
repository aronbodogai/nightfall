// Every intent a client may send, validated with zod (NFR-REL-7). The Storyteller sends host intents;
// players send player intents. The engine turns an accepted intent into an action.
import { z } from 'zod';
import { roleId, script } from './schema';
import { alignment, pid } from './state';

const seq = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER);
const freeText = z.string().trim().min(1).max(2000);
const id = z.number().int().min(1).max(1_000_000);
const stepKey = z.string().min(1).max(60);
const of = <T extends string, S extends z.ZodRawShape>(type: T, shape: S) => z.strictObject({ type: z.literal(type), seq, ...shape });

export const hostIntentSchemas = {
  set_agents: of('set_agents', { allowed: z.boolean() }),
  pair_tv: of('pair_tv', {}),
  kick: of('kick', { pid }),
  seat_move: of('seat_move', { pid, to: z.number().int().min(0).max(30) }),
  toggle_traveller: of('toggle_traveller', { pid }),
  set_selection: of('set_selection', { ids: z.array(roleId).max(20) }),
  random_selection: of('random_selection', {}),
  set_script: of('set_script', { script: script.nullable() }),
  deal: of('deal', {}),
  toggle_fabled: of('toggle_fabled', { id: roleId }),
  set_ghost_votes: of('set_ghost_votes', { on: z.boolean() }),
  start_game: of('start_game', {}),
  seat_traveller: of('seat_traveller', { pid, role: roleId, alignment, after: pid.nullable() }),
  set_player: of('set_player', { pid, role: roleId.nullable().optional(), fakeRole: roleId.nullable().optional(), alignment: alignment.nullable().optional() }),
  set_flag: of('set_flag', { pid, flag: z.enum(['drunk', 'poisoned', 'ghostVote', 'cursed', 'protected']), value: z.boolean() }),
  set_alive: of('set_alive', { pid, alive: z.boolean() }),
  set_reminders: of('set_reminders', { pid, reminders: z.array(z.string().trim().min(1).max(60)).max(20) }),
  private_message: of('private_message', { pid, text: freeText }),
  broadcast: of('broadcast', { text: freeText }),
  send_minion_info: of('send_minion_info', {}),
  send_demon_info: of('send_demon_info', {}),
  prompt: of('prompt', { key: stepKey }),
  host_choose: of('host_choose', { key: stepKey, pid }),
  set_choose: of('set_choose', { key: stepKey, n: z.number().int().min(0).max(3) }),
  send_info: of('send_info', { key: stepKey, text: freeText }),
  next_step: of('next_step', {}),
  prev_step: of('prev_step', {}),
  goto_step: of('goto_step', { index: z.number().int().min(0).max(100) }),
  toggle_death: of('toggle_death', { pid }),
  start_day: of('start_day', {}),
  toggle_noms: of('toggle_noms', {}),
  accept_request: of('accept_request', { id }),
  drop_request: of('drop_request', { id }),
  open_vote: of('open_vote', { nominator: pid, nominee: pid }),
  open_exile: of('open_exile', { caller: pid.nullable(), target: pid }),
  host_vote: of('host_vote', { pid, yes: z.boolean() }),
  cancel_vote: of('cancel_vote', {}),
  close_vote: of('close_vote', {}),
  resolve_duel: of('resolve_duel', { id, kill: z.boolean() }),
  end_day: of('end_day', { mode: z.enum(['kill', 'survive', 'none']) }),
  force_night: of('force_night', {}),
  force_day: of('force_day', {}),
  declare_winner: of('declare_winner', { side: z.enum(['good', 'evil']) }),
  new_game: of('new_game', {}),
};

export const playerIntentSchemas = {
  answer: of('answer', { promptId: id, targets: z.array(pid).max(4) }),
  nominate: of('nominate', { target: pid }),
  vote: of('vote', { yes: z.boolean() }),
  exile: of('exile', { target: pid }),
  duel: of('duel', { target: pid }),
  cancel_request: of('cancel_request', {}),
  leave: of('leave', {}),
};

const hostList = Object.values(hostIntentSchemas) as [typeof hostIntentSchemas.set_agents, ...(typeof hostIntentSchemas)[keyof typeof hostIntentSchemas][]];
const playerList = Object.values(playerIntentSchemas) as [typeof playerIntentSchemas.answer, ...(typeof playerIntentSchemas)[keyof typeof playerIntentSchemas][]];
export const hostIntent = z.discriminatedUnion('type', hostList);
export const playerIntent = z.discriminatedUnion('type', playerList);
export const intent = z.discriminatedUnion('type', [...hostList, ...playerList]);
export type HostIntent = z.infer<typeof hostIntent>;
export type PlayerIntent = z.infer<typeof playerIntent>;
export type Intent = z.infer<typeof intent>;
export const isHostIntent = (value: Intent): value is HostIntent => value.type in hostIntentSchemas;

type Strip<T> = T extends unknown ? Omit<T, 'seq'> : never;
export type HostCommand = Strip<Exclude<HostIntent, { type: 'pair_tv' }>>;
export type PlayerCommand = Strip<Exclude<PlayerIntent, { type: 'leave' }>>;
