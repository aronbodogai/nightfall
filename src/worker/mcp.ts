// Headless play over MCP (NFR-MCP-1…8): a stateless JSON-RPC endpoint at /mcp. Every tool goes through the
// same Room methods, engine and per-viewer projection as the WebSocket, so agents get the same rules and the
// same information limits as people. Locally MCP_DEV_LOGIN="1" stands in for the Cloudflare Access login.
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { z } from 'zod';
import { languages, ruleKeys, translator, type Language } from '../shared/i18n';
import { hostIntentSchemas, playerIntentSchemas, type Intent } from '../shared/intents';
import { BASE_ROLES, BASE_TRAVELLERS } from '../shared/roles';
import {
  createInput, errors, intentReply, joinInput, MAX_MESSAGE, roomCode, seatView, sessionSchema, token, type ErrorCode,
} from '../shared/protocol';
import type { RoomView } from '../shared/views';
import { createRoom, joinRoom, json, readJson } from './api';
import type { Env } from './env';
import { fingerprint } from './identity';

const rpc = z.strictObject({
  jsonrpc: z.literal('2.0'), id: z.union([z.string(), z.number()]).optional(), method: z.string(), params: z.record(z.string(), z.unknown()).optional(),
});
const session = { code: roomCode, token };
const language = z.enum(languages);
const intentTools = { ...hostIntentSchemas, ...playerIntentSchemas };
type IntentTool = keyof typeof intentTools;
// Each intent tool takes the intent's own fields (without `type`) plus the seat's room code and token.
const intentInputs = Object.fromEntries(Object.entries(intentTools).map(([name, schema]) => {
  const { type: _type, ...shape } = (schema as z.ZodObject).shape;
  return [name, z.strictObject({ ...shape, ...session })];
})) as unknown as Record<IntentTool, z.ZodObject>;
const tools = {
  read_rules: z.strictObject({ language: language.optional() }),
  create_room: createInput,
  join_room: joinInput.extend({ code: roomCode }),
  read_view: z.strictObject({ ...session, language: language.optional() }),
  wait_for_change: z.strictObject({ ...session, after: z.string().min(1).max(80), language: language.optional() }),
  ...intentInputs,
};
type ToolName = keyof typeof tools;
const toolNames = Object.keys(tools) as [ToolName, ...ToolName[]];

const descriptions: Record<ToolName, string> = {
  read_rules: 'Read the rules of Nightfall and every built-in character, in English or Hungarian.',
  create_room: 'Create a room. You become its Storyteller (not a player). Returns the Storyteller credential.',
  join_room: 'Join a room as a labelled agent player, or as a spectator or TV (TV needs the pairing code). Returns your credential; call read_view next to see your seat id (me.pid).',
  read_view: 'Read the room as your seat sees it, with messages rendered as text in `rendered`.',
  wait_for_change: 'Wait until your view version differs from `after`, or 50 seconds. If nothing changed you get only `{ unchanged: true, version }`. If something changed you usually get `changes`: only what changed since your last reply, at any depth. Merge it into your copy: objects are merged field by field, null means a field was removed, and a list that only grew (messages, log, nominations) comes as `<name>Added` with just the new entries; any other list comes whole. `rendered` likewise holds only what changed (`inboxAdded` for new messages). When the server has no record of your last view you get the whole view instead, without the script (read_view has it). Always pass the returned `version` as the next `after`. The version is a fingerprint of the game as your seat sees it (who is online is left out), not a counter: compare it for equality only.',
  set_agents: 'Storyteller: allow or refuse agent players.',
  pair_tv: 'Storyteller: get a 6-digit TV pairing code, valid 10 minutes.',
  kick: 'Storyteller: remove a player before the game, or a player waiting to be seated during it.',
  seat_move: 'Storyteller (lobby): move a player to another seat position (0-based).',
  toggle_traveller: 'Storyteller (lobby): mark or unmark a seated player as a Traveller.',
  set_selection: 'Storyteller (lobby): choose the character ids in the bag (one per non-Traveller player).',
  random_selection: 'Storyteller (lobby): pick a random bag with the recommended counts.',
  set_script: 'Storyteller (lobby): use an imported script (parsed Script object) or null for the built-in set.',
  deal: 'Storyteller (lobby): deal the bag to the players at random.',
  toggle_fabled: 'Storyteller: put a Fabled or Loric from the script in or out of play.',
  set_ghost_votes: 'Storyteller: turn the ghost-vote rule on or off.',
  start_game: 'Storyteller: start the game after dealing; the first night begins.',
  seat_traveller: 'Storyteller (during the game): seat a waiting player as a Traveller with a character and alignment.',
  set_player: 'Storyteller: change a player\'s character, the character they think they are, or their alignment.',
  set_flag: 'Storyteller: set drunk, poisoned, ghostVote, cursed or protected on a player.',
  set_alive: 'Storyteller: kill or revive a player.',
  set_reminders: 'Storyteller: set reminder tokens on a player.',
  private_message: 'Storyteller: send a private message to one player.',
  broadcast: 'Storyteller: send a message to every player.',
  send_minion_info: 'Storyteller (first night, 7+ players): tell the Minions who the Demon and other Minions are, then advance.',
  send_demon_info: 'Storyteller (first night, 7+ players): tell the Demon its Minions and three bluffs, then advance.',
  prompt: 'Storyteller (night): ask the player of a night step to choose players on their phone.',
  host_choose: 'Storyteller (night): toggle a player in a night step\'s choice on the player\'s behalf.',
  set_choose: 'Storyteller (night): override how many players a night step picks (0–3).',
  send_info: 'Storyteller (night): send private night information to the player of a step.',
  next_step: 'Storyteller (night): apply the current step and go to the next one.',
  prev_step: 'Storyteller (night): go back one step.',
  goto_step: 'Storyteller (night): jump to a step by index.',
  toggle_death: 'Storyteller (dawn): add or remove a player from tonight\'s deaths.',
  start_day: 'Storyteller (dawn): start the day; tonight\'s deaths are announced.',
  toggle_noms: 'Storyteller (day): open or close nominations.',
  accept_request: 'Storyteller (day): accept a player\'s nomination or exile request by id.',
  drop_request: 'Storyteller: decline a player\'s request by id.',
  open_vote: 'Storyteller (day): open a vote with a nominator and nominee.',
  open_exile: 'Storyteller (day): open an exile call on a Traveller.',
  host_vote: 'Storyteller: set a player\'s hand during the open vote.',
  cancel_vote: 'Storyteller: cancel the open vote without counting it.',
  close_vote: 'Storyteller: count the open vote.',
  resolve_duel: 'Storyteller (day): resolve a duel request: kill the target or nothing happens.',
  end_day: 'Storyteller (day): end the day: kill (execute the player on the block), survive, or none.',
  force_night: 'Storyteller: jump to the next night.',
  force_day: 'Storyteller: jump to the next day.',
  declare_winner: 'Storyteller: end the game with a winner (good, evil or none).',
  new_game: 'Storyteller (after a game): start a new game with the same players.',
  answer: 'Player (night): answer your prompt with the chosen player ids.',
  nominate: 'Player (day, nominations open): ask the Storyteller to nominate a player. It is a request: `me.request` shows it until the Storyteller opens the vote or declines it. A new request replaces your pending one. `ok` means it was received: if it breaks a rule (nominations closed, already nominated today) the refusal arrives as a message in `me.msgs`. Pick targets from `me.nominatable`.',
  vote: 'Player: raise (yes) or lower your hand in the open vote. `me.canVote` is true when you may vote on the open vote now; `seats[].canVote` says whether a player still has a vote at all (alive, or dead with an unspent ghost vote).',
  exile: 'Player (day): call for the exile of a Traveller (targets in `me.exilable`). A refusal arrives as a message in `me.msgs`.',
  duel: 'Player (day): as the Duelist, challenge a player once per game. Only when me.canDuel is true (otherwise refused). ok means the request reached the Storyteller, who resolves it; the result is announced to everyone.',
  cancel_request: 'Player: withdraw your pending request.',
  leave: 'Player: leave the room. Before the game your seat goes; during it the Storyteller keeps it.',
};

const agentView = seatView.extend({
  rendered: z.strictObject({
    announce: z.string(),
    character: z.string().nullable(),
    prompt: z.string().nullable(),
    inbox: z.array(z.string()),
    log: z.array(z.string()),
  }),
});
const rulesOutput = z.strictObject({
  sections: z.array(z.strictObject({ key: z.string(), text: z.string() })),
  characters: z.array(z.strictObject({ id: z.string(), team: z.string(), name: z.string(), ability: z.string() })),
});
const outputs: Record<ToolName, z.ZodType> = {
  ...Object.fromEntries(Object.keys(intentTools).map((name) => [name, intentReply])) as unknown as Record<IntentTool, z.ZodType>,
  read_rules: rulesOutput,
  create_room: sessionSchema,
  join_room: sessionSchema,
  read_view: agentView,
  wait_for_change: z.union([
    z.strictObject({ unchanged: z.literal(true), version: z.string(), serverNow: z.number(), lastSeq: z.number().int().nonnegative() }),
    agentView.extend({ view: z.record(z.string(), z.unknown()) }),
    z.strictObject({
      changes: z.record(z.string(), z.unknown()), version: z.string(), serverNow: z.number(), lastSeq: z.number().int().nonnegative(),
      rendered: z.record(z.string(), z.unknown()),
    }),
  ]),
};
const failure = z.strictObject({ ok: z.literal(false), code: errors, message: z.string() });
const outputSchema = (name: ToolName) => z.union([
  z.strictObject({ ok: z.literal(true), code: z.literal('ok'), data: outputs[name], message: z.string() }), failure,
]);
const supportedVersions = ['2025-11-25', '2025-06-18', '2025-03-26'];
const keySets = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

async function authenticate(request: Request, env: Env) {
  if (env.LOCAL_DEV === '1' && env.MCP_DEV_LOGIN === '1') return 'agent:local-dev';
  const assertion = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!assertion || !env.CF_ACCESS_TEAM_URL || !env.CF_ACCESS_AUD) return null;
  try {
    const issuer = new URL(env.CF_ACCESS_TEAM_URL).origin;
    if (!issuer.startsWith('https://')) return null;
    const keys = keySets.get(issuer) ?? createRemoteJWKSet(new URL('/cdn-cgi/access/certs', issuer));
    keySets.set(issuer, keys);
    const { payload } = await jwtVerify(assertion, keys, { issuer, audience: env.CF_ACCESS_AUD, algorithms: ['RS256'] });
    return payload.sub ? `agent:${await fingerprint(payload.sub)}` : null;
  } catch {
    return null;
  }
}

export function resourceMetadata(request: Request, env: Env) {
  if (!env.CF_ACCESS_TEAM_URL) return json({ code: 'not_found' }, 404);
  const resource = new URL('/mcp', env.PUBLIC_ORIGIN || request.url);
  return json({ resource: resource.href, authorization_servers: [resource.origin], bearer_methods_supported: ['header'] });
}

function rules(lang: Language) {
  const t = translator(lang);
  return {
    sections: ruleKeys.map((key) => ({ key, text: t.rule(key) })),
    characters: [...BASE_ROLES, ...BASE_TRAVELLERS].map((role) => ({
      id: role.id, team: t.team(role.team), name: t.roleName(role.id, role.id, false), ability: t.roleAbility(role.id, '', false),
    })),
  };
}

// Messages travel as codes; an agent also gets them rendered in its language.
function render(view: RoomView, lang: Language) {
  const t = translator(lang);
  if (view.kind === 'host') {
    return {
      announce: t.msg(view.game.announce), character: null, prompt: null, inbox: [],
      log: view.game.log.slice(-30).map((entry) => `[${entry.phase}] ${t.msg(entry.text)}`),
    };
  }
  const me = view.kind === 'player' ? view.me : null;
  const role = me?.role;
  return {
    announce: t.msg(view.announce),
    character: role ? `${t.roleName(role.id, role.name, role.imported)} (${t.team(role.team)}): ${t.roleAbility(role.id, role.ability, role.imported)}` : null,
    prompt: me?.prompt ? `${t.msg(me.prompt.role)}: ${t.msg(me.prompt.ability)} — ${t.t('mcpChoose', { min: me.prompt.min, max: me.prompt.max, id: me.prompt.id })}` : null,
    inbox: (me?.msgs ?? []).map((entry) => t.msg(entry.text)),
    log: [],
  };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
// The fields of `next` that differ from `before`, at any depth: objects are compared field by field, a removed
// field is null, and a list that only grew is sent as `<key>Added` with just the new entries.
function delta(before: Record<string, unknown>, next: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of new Set([...Object.keys(before), ...Object.keys(next)])) {
    if (key === 'version' || key === 'script') continue;
    const a = before[key]; const b = next[key];
    if (same(a, b)) continue;
    if (isRecord(a) && isRecord(b)) {
      out[key] = delta(a, b);
    } else if (Array.isArray(a) && Array.isArray(b) && b.length > a.length && a.every((entry, i) => same(entry, b[i]))) {
      out[`${key}Added`] = b.slice(a.length);
    } else out[key] = b ?? null;
  }
  return out;
}

// read_view sends the whole view. A long poll repeats itself, so wait_for_change sends only the version when
// nothing changed, only the changed fields when the room still has the view this seat saw last, and otherwise
// the view without the script, which only changes in the lobby and is in read_view.
export function viewReply(data: { view: RoomView; serverNow: number; lastSeq: number; previous?: RoomView }, after: string | undefined, lang: Language) {
  const { view, serverNow, lastSeq, previous } = data;
  if (after === undefined) return { view, serverNow, lastSeq, rendered: render(view, lang) };
  if (view.version === after) return { unchanged: true as const, version: view.version, serverNow, lastSeq };
  if (previous) {
    return {
      changes: delta(previous as unknown as Record<string, unknown>, view as unknown as Record<string, unknown>),
      version: view.version, serverNow, lastSeq,
      rendered: delta(render(previous, lang), render(view, lang)),
    };
  }
  const { script: _script, ...lean } = view as RoomView & { script?: unknown };
  return { view: lean, serverNow, lastSeq, rendered: render(view, lang) };
}

type Reply = { ok: true; data: unknown } | { ok: false; code: ErrorCode };
async function call(env: Env, principal: string, name: ToolName, args: Record<string, unknown>): Promise<Reply> {
  const lang = (args.language as Language | undefined) ?? 'en';
  if (name === 'read_rules') return { ok: true, data: rules(lang) };
  if (name === 'create_room') return createRoom(env, principal, args as z.infer<typeof createInput>, principal);
  if (name === 'join_room') {
    const { code, ...input } = args as z.infer<typeof tools.join_room>;
    return joinRoom(env, principal, code, input, principal);
  }
  const { code, token: secret, language: _language, ...input } = args as { code: string; token: string; language?: string };
  // The Durable Object stub's RPC types are too deep for the checker here; these are the Room methods' types.
  const room = env.ROOMS.getByName(code) as unknown as {
    agentView(secret: string, principal: string, after?: string): Promise<{ ok: true; data: { view: RoomView; serverNow: number; lastSeq: number; previous?: RoomView } } | { ok: false; code: ErrorCode }>;
    agentAction(secret: string, principal: string, intent: Intent): Promise<Reply>;
  };
  if (name === 'read_view' || name === 'wait_for_change') {
    const after = name === 'wait_for_change' ? (input as { after?: string }).after : undefined;
    const reply = await room.agentView(secret, principal, after);
    return reply.ok ? { ok: true, data: viewReply(reply.data, after, lang) } : reply;
  }
  const action = intentTools[name].safeParse({ ...input, type: name });
  return action.success ? room.agentAction(secret, principal, action.data as Intent) : { ok: false, code: 'bad_input' };
}

export async function handleMcp(request: Request, env: Env) {
  const url = new URL(request.url);
  const origin = request.headers.get('Origin');
  if (origin && origin !== url.origin) return json({ code: 'forbidden' }, 403);
  const principal = await authenticate(request, env);
  if (!principal) return json({ code: 'unauthorized' }, 401, {
    'WWW-Authenticate': `Bearer resource_metadata="${new URL('/.well-known/oauth-protected-resource/mcp', url).href}"`,
  });
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });
  const version = request.headers.get('MCP-Protocol-Version');
  if (version && !supportedVersions.includes(version)) return json({ code: 'bad_input' }, 400);
  if (!await env.DIRECTORY.getByName(principal).consume('agent')) return json({ code: 'rate_limit' }, 429);
  const requestData = rpc.safeParse(await readJson(request, MAX_MESSAGE));
  const id = requestData.data?.id ?? null;
  const result = (value: unknown) => json({ jsonrpc: '2.0', id, result: value });
  const error = (code: number, message: string) => json({ jsonrpc: '2.0', id, error: { code, message } });
  if (!requestData.success) return error(-32600, 'Invalid Request');
  const { method, params } = requestData.data;
  if (id === null) return new Response(null, { status: 202 });
  if (method === 'initialize') return result({
    protocolVersion: typeof params?.protocolVersion === 'string' && supportedVersions.includes(params.protocolVersion) ? params.protocolVersion : supportedVersions[0],
    capabilities: { tools: {} },
    serverInfo: { name: 'nightfall', version: '2.0.0' },
    instructions: 'Nightfall: a social deduction game run by a Storyteller. Call read_rules first. Use read_view and wait_for_change to follow the game; every action needs a fresh, increasing `seq` (wait_for_change and read_view take no seq). Players need join_room, read_view, wait_for_change, answer, nominate, vote and leave: if your client loads tools on demand, load all of them at once.',
  });
  if (method === 'ping') return result({});
  if (method === 'tools/list') return result({ tools: toolNames.map((name) => ({
    name, description: descriptions[name], inputSchema: z.toJSONSchema(tools[name], { io: 'input' }),
    outputSchema: { type: 'object', ...z.toJSONSchema(outputSchema(name)) },
  })) });
  if (method !== 'tools/call') return error(-32601, 'Method not found');
  const name = z.enum(toolNames).safeParse(params?.name);
  if (!name.success) return error(-32602, 'Unknown tool');
  const args = tools[name.data].safeParse(params?.arguments);
  const lang = language.safeParse((params?._meta as { locale?: unknown } | undefined)?.locale).data
    ?? (args.success ? (args.data as { language?: Language }).language : undefined) ?? 'en';
  const reply: Reply = args.success ? await call(env, principal, name.data, args.data as Record<string, unknown>) : { ok: false, code: 'bad_input' };
  const t = translator(lang);
  const payload = outputSchema(name.data).safeParse(reply.ok
    ? { ...reply, code: 'ok', message: t.t('ok') }
    : { ...reply, message: t.error(reply.code) });
  if (!payload.success) return error(-32603, 'Internal error');
  return result({ content: [{ type: 'text', text: JSON.stringify(payload.data) }], structuredContent: payload.data, isError: !reply.ok });
}
