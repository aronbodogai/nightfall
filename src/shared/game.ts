// Nightfall engine. Pure: no I/O, timers or Math.random (NFR-MNT-2). Time comes in on every action
// (`at`) and randomness from the seeded RNG stored in the state, so seed + ordered actions replay
// exactly (NFR-REL-1). The Storyteller decides every ruling (GAME_RULES §4.2); the engine applies them.
import type { HostCommand, PlayerCommand } from './intents';
import { BASE_ROLES, BASE_TRAVELLERS, isEvilTeam, setupFor } from './roles';
import type { Msg, MsgNode, Param, Role, RoleRef, SetupCounts } from './schema';
import type { Dawn, Game, PlayerState, Step, Vote } from './state';
import type { MsgKey } from './i18n';

export const MAX_SEATS = 20;
export const MAX_BAG = 15;
const MAX_TRAVELLERS = 5;
export const MAX_PLAYERS = 25;
export const DAY_CAP = 30;
export const LOBBY_LIMIT = 30 * 60 * 1000;
export const GAME_LIMIT = 6 * 60 * 60 * 1000;

export type GameError =
  | 'game_started' | 'not_started' | 'game_over' | 'room_full' | 'agents_disabled' | 'unknown_player' | 'bad_role'
  | 'bad_selection' | 'too_many_bag' | 'not_dealt' | 'traveller_role' | 'not_night' | 'not_day' | 'bad_step' | 'no_prompt'
  | 'bad_targets' | 'vote_open' | 'no_vote' | 'refused' | 'no_request' | 'not_pending' | 'seats_full';

export type Action =
  | (HostCommand & { by: 'host'; at: number })
  | (PlayerCommand & { by: string; at: number })
  | { type: 'join'; name: string; kind: 'human' | 'agent'; at: number }
  | { type: 'leave'; pid: string; at: number };

export interface Result { game: Game; error?: GameError; joined?: string; removed?: string[] }

// ---------- randomness ----------
function random(g: Game) {
  // mulberry32
  g.rng = (g.rng + 0x6d2b79f5) | 0;
  let t = g.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
function shuffle<T>(g: Game, list: readonly T[]) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random(g) * (i + 1));
    [a[i], a[j]] = [a[j] as T, a[i] as T];
  }
  return a;
}
function pick<T>(g: Game, list: readonly T[]): T | undefined {
  return list.length ? list[Math.floor(random(g) * list.length)] : undefined;
}

// ---------- messages ----------
export const L = (k: MsgKey, v?: Record<string, Param>): MsgNode => (v ? { k, v } : { k });

// ---------- creation ----------
export function createGame(seed: number, agentsAllowed: boolean): Game {
  return {
    v: 2, revision: 0, rng: seed | 0, phase: 'lobby', locked: false, day: 0, night: 0, agentsAllowed, startedAt: null,
    seats: [], players: {}, nextPid: 1, selection: [], dealt: false, bluffs: [], steps: [], stepIdx: 0,
    nominations: [], vote: null, block: null, highest: 0, nomsOpen: false, requests: [], requestSeq: 1,
    executedToday: null, lastExecuted: null, debtorNight: false, dawn: null, winner: null, log: [], announce: '',
    promptSeq: 1, script: null, ghostVotes: true, travellerPids: [], pending: [], fabledOn: [], exiledToday: [],
  };
}

function newPlayer(pid: string, name: string, kind: PlayerState['kind'], late: boolean): PlayerState {
  return {
    pid, name, kind, late, left: false, role: null, fakeRole: null, alignment: null, alive: true, ghostVote: true,
    cursed: false, protected: false, drunk: false, poisoned: false, exiled: false, sentinelUsed: false, luckyUsed: false,
    duelUsed: false, hollowUsed: false, nominated: false, wasNominated: false, reminders: [], msgs: [], prompt: null, evilInfo: null,
  };
}
// A fresh character state that keeps the player's identity and inbox.
function resetPlayer(p: PlayerState, keepMsgs: boolean): PlayerState {
  return { ...newPlayer(p.pid, p.name, p.kind, p.late), left: p.left, msgs: keepMsgs ? p.msgs : [] };
}

// ---------- characters ----------
export function scriptTravellers(g: Game): Role[] { return g.script ? g.script.travellers : BASE_TRAVELLERS; }
export function scriptFabled(g: Game): Role[] { return g.script ? g.script.fabled : []; }
export function coreRoles(g: Game): Role[] { return g.script ? g.script.roles : BASE_ROLES; }
export function allRoles(g: Game): Role[] { return [...coreRoles(g), ...scriptTravellers(g), ...scriptFabled(g)]; }
const UNKNOWN: Role = { id: 'unknown', name: '?', team: 'townsfolk', ability: '', icon: '❔', image: [], imported: true };
export function roleOf(g: Game, id: string | null | undefined): Role {
  if (!id) return UNKNOWN;
  return allRoles(g).find((r) => r.id === id) ?? [...BASE_ROLES, ...BASE_TRAVELLERS].find((r) => r.id === id) ?? { ...UNKNOWN, id, name: id };
}
export const roleRef = (r: Role): Param => ({ role: r.id, n: r.name, i: r.imported });
export const abilityRef = (r: Role): Param => ({ ability: r.id, n: r.ability, i: r.imported });

// ---------- queries ----------
export const playersOf = (g: Game, ids: readonly string[]) => ids.map((id) => g.players[id]).filter((p): p is PlayerState => !!p);
export const seatList = (g: Game) => playersOf(g, g.seats);
export const alivePlayers = (g: Game) => seatList(g).filter((p) => p.alive);
export const threshold = (g: Game) => Math.ceil(alivePlayers(g).length / 2);
export const exileThreshold = (g: Game) => Math.ceil(seatList(g).length / 2);
export const pname = (g: Game, id: string | null | undefined) => (id && g.players[id] ? g.players[id].name : '?');
export const isTraveller = (g: Game, p: PlayerState | undefined) => !!p && (g.travellerPids.includes(p.pid) || (!!p.role && roleOf(g, p.role).team === 'traveller'));
// Alignment: a Storyteller override (Travellers, alignment changes) wins over the character type.
export const isEvil = (g: Game, p: PlayerState | undefined) => !!p && (p.alignment ? p.alignment === 'evil' : !!p.role && isEvilTeam(roleOf(g, p.role).team));
export const shownRole = (p: PlayerState) => p.fakeRole ?? p.role;
// Drunk or poisoned (incl. the Hexer's curse), the Sleepwalker, or anyone who "thinks they are" another character.
export const malfunctioning = (p: PlayerState) => p.cursed || p.drunk || p.poisoned || p.role === 'sleepwalker' || (!!p.fakeRole && p.fakeRole !== p.role);
// Living players always vote; dead players only while they hold their ghost vote (if that rule is on).
export const canVote = (g: Game, p: PlayerState | undefined) => !!p && (p.alive || (g.ghostVotes && p.ghostVote));
// Exile is not a vote: every player, alive or dead, may support it without spending anything.
export const canVoteOn = (g: Game, p: PlayerState | undefined, v: Vote | null) => !!p && (v?.kind === 'exile' ? true : canVote(g, p));
export const voteWeight = (p: PlayerState) => (p.role === 'magistrate' && !p.cursed && !p.drunk && !p.poisoned && p.alive ? 2 : 1);
export function tallyYes(g: Game, v: Vote) {
  let n = 0;
  for (const [id, yes] of Object.entries(v.votes)) {
    const p = g.players[id];
    if (yes && p && canVoteOn(g, p, v)) n += v.kind === 'exile' ? 1 : voteWeight(p);
  }
  return n;
}
export const voteNeed = (g: Game, v: Vote | null) => (v?.kind === 'exile' ? exileThreshold(g) : threshold(g));
// Travellers are outside the setup counts.
export const bagPlayers = (g: Game) => seatList(g).filter((p) => !g.travellerPids.includes(p.pid));
export const recommended = (g: Game): SetupCounts => setupFor(bagPlayers(g).length);

// ---------- log and inbox ----------
function msg(g: Game, id: string, text: Msg, at: number) {
  const p = g.players[id];
  if (p) p.msgs = [...p.msgs, { text, ts: at }].slice(-60);
}
function msgAll(g: Game, text: Msg, at: number) { for (const p of seatList(g)) msg(g, p.pid, text, at); }
function log(g: Game, text: Msg, at: number) {
  g.log = [...g.log, { text, ts: at, phase: g.phase === 'night' ? `N${g.night}` : g.phase === 'day' ? `D${g.day}` : g.phase === 'over' ? 'END' : 'SET' }].slice(-500);
}

// ---------- setup ----------
function randomSelection(g: Game) {
  const [nt, no, nm, nd] = recommended(g);
  const byTeam = (team: string) => shuffle(g, coreRoles(g).filter((r) => r.team === team).map((r) => r.id));
  g.selection = [...byTeam('townsfolk').slice(0, nt), ...byTeam('outsider').slice(0, no), ...byTeam('minion').slice(0, nm), ...byTeam('demon').slice(0, nd)];
}

function deal(g: Game): GameError | undefined {
  const bag = bagPlayers(g);
  if (bag.length > MAX_BAG) return 'too_many_bag';
  if (g.selection.length !== bag.length || !bag.length) return 'bad_selection';
  const roles = shuffle(g, g.selection);
  bag.forEach((p, i) => { g.players[p.pid] = { ...resetPlayer(p, false), role: roles[i] ?? null }; });
  // Travellers keep the character the Storyteller picked for them (default: the first on the script), good by default.
  const travellers = scriptTravellers(g);
  for (const id of g.travellerPids) {
    const p = g.players[id];
    if (!p) continue;
    const keep = p.role && roleOf(g, p.role).team === 'traveller' ? p.role : travellers[0]?.id ?? null;
    g.players[id] = { ...resetPlayer(p, false), role: keep, alignment: p.alignment ?? 'good' };
  }
  const notInPlay = coreRoles(g).filter((r) => r.team === 'townsfolk' && !g.selection.includes(r.id)).map((r) => r.id);
  const sleeper = bagPlayers(g).find((p) => p.role === 'sleepwalker');
  if (sleeper) sleeper.fakeRole = pick(g, notInPlay) ?? 'archivist';
  // Bluffs: Townsfolk not in play, never the Sleepwalker's character (that would expose them).
  g.bluffs = shuffle(g, notInPlay.filter((id) => id !== sleeper?.fakeRole)).slice(0, 3);
  // Preserve previous seeds when enough Townsfolk are available.
  if (g.bluffs.length < 3) {
    const outsiders = coreRoles(g).filter(r => r.team === 'outsider' && !g.selection.includes(r.id));
    g.bluffs.push(...shuffle(g, outsiders.map(r => r.id)).slice(0, 3 - g.bluffs.length));
  }
  g.dealt = true;
  return undefined;
}

// A Traveller's character is announced to everyone; an evil Traveller privately learns who the Demon is.
function announceTravellers(g: Game, list: PlayerState[], at: number) {
  for (const p of list) {
    if (!p.role) continue;
    const r = roleOf(g, p.role);
    msgAll(g, L('travellerPublic', { name: p.name, role: roleRef(r) }), at);
    log(g, L('travellerLog', { name: p.name, role: roleRef(r), align: L(isEvil(g, p) ? 'evil' : 'good') }), at);
    msg(g, p.pid, L('youAre', { role: roleRef(r), ability: abilityRef(r) }), at);
    msg(g, p.pid, L(isEvil(g, p) ? 'alignEvil' : 'alignGood'), at);
    if (isEvil(g, p)) {
      const demons = seatList(g).filter((x) => x.role && roleOf(g, x.role).team === 'demon').map((x) => x.name);
      if (demons.length) { msg(g, p.pid, L('evilTeamDemon', { demon: demons }), at); p.evilInfo = { demon: demons }; }
    }
  }
}

function startGame(g: Game, at: number): GameError | undefined {
  if (g.seats.length < 3) return 'bad_selection';
  if (!g.dealt || seatList(g).some((p) => !isTraveller(g, p) && !p.role)) return 'not_dealt';
  if (seatList(g).some((p) => isTraveller(g, p) && !p.role)) return 'traveller_role';
  g.locked = true;
  g.startedAt = at;
  announceTravellers(g, seatList(g).filter((p) => isTraveller(g, p)), at);
  for (const p of seatList(g)) {
    if (isTraveller(g, p)) continue;
    const r = roleOf(g, shownRole(p));
    msg(g, p.pid, L('youAre', { role: roleRef(r), ability: abilityRef(r) }), at);
  }
  log(g, L('gameStarted', { n: seatList(g).length }), at);
  startNight(g, at);
  return undefined;
}

// ---------- night ----------
function startNight(g: Game, at: number) {
  g.night += 1; g.phase = 'night'; g.vote = null; g.nomsOpen = false;
  g.requests = g.requests.filter((r) => r.kind !== 'nominate');
  for (const p of seatList(g)) { p.cursed = false; p.protected = false; p.prompt = null; }
  const first = g.night === 1;
  const steps: Step[] = [];
  const blank = { choice: [], status: 'pending' as const, sent: '', chooseN: null, sug: null, sugFor: null };
  // Minion and Demon info: first night only, with 7+ players (Travellers not counted). Their place in the
  // night comes from the script's or night sheet's markers when present.
  const markers = g.script?.markers.first ?? {};
  if (first && bagPlayers(g).length >= 7) {
    steps.push({ key: 'minion_info', kind: 'minion_info', order: markers.minioninfo ?? -2, ...blank });
    steps.push({ key: 'demon_info', kind: 'demon_info', order: markers.demoninfo ?? -1, ...blank });
  }
  for (const p of seatList(g)) {
    if (!p.alive) continue;
    const r = roleOf(g, shownRole(p));
    const n = first ? r.first : r.other;
    if (!n) continue;
    steps.push({ key: `${p.pid}:${r.id}`, kind: 'role', order: n.order, pid: p.pid, roleId: r.id, ...blank });
  }
  steps.sort((a, b) => a.order - b.order);
  steps.push({ key: 'dawn', kind: 'dawn', order: 100_000, ...blank });
  g.steps = steps; g.stepIdx = 0; g.dawn = null;
  g.announce = L('nightAnnounce', { n: g.night });
  log(g, L('nightBegins', { n: g.night }), at);
  enterStep(g);
}

export function stepDef(g: Game, st: Step) {
  const p = g.players[st.pid ?? ''];
  const r = roleOf(g, st.roleId);
  const n = (g.night === 1 ? r.first : r.other) ?? { order: 0 };
  // The Storyteller can override how many players a character picks (needed for imported characters).
  const choose = st.chooseN ?? n.choose ?? 0;
  let upTo = st.chooseN != null ? 0 : n.upTo ?? 0;
  if (n.effect === 'kill' && g.debtorNight) upTo = 2;
  if (st.roleId === 'hollow' && p?.hollowUsed && !g.debtorNight) upTo = 0;
  return { p, r, n, choose, max: Math.max(choose, upTo) };
}

// Suggested true answers for the Storyteller to send (edited when the player malfunctions). Computed
// once per choice so random answers stay stable, from the seeded RNG.
function suggestion(g: Game, st: Step): Msg | null {
  const { p, n } = stepDef(g, st);
  if (!p) return null;
  const ch = st.choice.map((id) => g.players[id]).filter((x): x is PlayerState => !!x);
  const ps = seatList(g);
  switch (n.info) {
    case 'archivist': {
      const inPlay = pick(g, ps.filter((x) => x.pid !== p.pid && x.role).map((x) => roleOf(g, x.role)));
      const out = pick(g, coreRoles(g).filter((r) => !ps.some((x) => x.role === r.id)));
      return inPlay && out ? L('sugArchivist', { a: roleRef(inPlay), b: roleRef(out) }) : null;
    }
    case 'twin': {
      const good = pick(g, ps.filter((x) => x.pid !== p.pid && !isEvil(g, x)));
      return good ? L('sugTwin', { name: good.name }) : L('sugTwinNone');
    }
    case 'census': {
      const i = g.seats.indexOf(p.pid);
      let count = 0;
      for (let k = 1; k <= 3 && k < ps.length; k++) if (isEvil(g, ps[(i + k) % ps.length])) count++;
      return L('sugCensus', { n: count });
    }
    case 'cartographer': {
      const target = ch[0];
      if (!target) return null;
      const alive = ps.filter((x) => x.alive || x.pid === target.pid);
      const i = alive.findIndex((x) => x.pid === target.pid);
      const around = alive.length > 2
        ? [alive[(i - 1 + alive.length) % alive.length], alive[(i + 1) % alive.length]]
        : alive.filter((x) => x.pid !== target.pid);
      return L('sugCartographer', { n: around.filter((x) => isEvil(g, x)).length, name: target.name });
    }
    case 'oracle': {
      const [a, b] = ch;
      if (!a || !b) return null;
      return ch.some((x) => roleOf(g, x.role).team === 'minion') ? L('sugOracleYes', { a: a.name, b: b.name }) : L('sugOracleNo', { a: a.name, b: b.name });
    }
    case 'tracker': {
      const target = ch[0];
      if (!target) return null;
      const other = g.steps.find((x) => x.kind === 'role' && x.pid === target.pid && x.choice.length);
      return other ? L('sugTracker', { name: target.name, targets: other.choice.map((id) => pname(g, id)) }) : L('sugTrackerNone', { name: target.name });
    }
    case 'gravedigger': {
      const executed = g.lastExecuted ? g.players[g.lastExecuted] : undefined;
      return executed ? L(isEvil(g, executed) ? 'sugGraveEvil' : 'sugGraveGood', { name: executed.name }) : L('sugGraveNone');
    }
    case 'whisperer': {
      const target = ch[0];
      return target ? L('sugWhisperer', { name: target.name, role: roleRef(roleOf(g, target.role)) }) : null;
    }
    default:
      return null;
  }
}
function refreshSuggestion(g: Game, st: Step) {
  if (st.kind !== 'role') return;
  const key = st.choice.join(',');
  if (st.sugFor === key && st.sug != null) return;
  st.sug = suggestion(g, st);
  st.sugFor = key;
}
// Storyteller-only notes (never sent to the player): malfunction and Mimic warnings.
export function suggestionNotes(g: Game, st: Step): Msg[] {
  const { p, n } = stepDef(g, st);
  if (!p) return [];
  const notes: Msg[] = [];
  if (malfunctioning(p)) notes.push(L(p.role === 'sleepwalker' ? 'noteMalSleepwalker' : 'noteMal'));
  if (seatList(g).some((x) => x.role === 'mimic' && x.alive) && n.info && ['census', 'cartographer', 'oracle', 'gravedigger'].includes(n.info)) notes.push(L('noteMimic'));
  return notes;
}

function enterStep(g: Game) {
  const st = g.steps[g.stepIdx];
  if (!st) return;
  if (st.kind === 'dawn') computeDawn(g);
  else refreshSuggestion(g, st);
}

function promptPlayer(g: Game, st: Step) {
  const { p, r, choose, max, n } = stepDef(g, st);
  if (!p) return;
  p.prompt = { id: g.promptSeq++, step: st.key, role: L('roleOnly', { role: roleRef(r) }), ability: L('abilityOnly', { ability: abilityRef(r) }), min: choose, max, notSelf: !!n.notSelf };
  st.status = 'prompted';
}

function applyImmediateEffects(g: Game, st: Step) {
  const { p, n } = stepDef(g, st);
  if (!p) return;
  if (n.effect === 'curse' && !malfunctioning(p)) for (const id of st.choice) { const t = g.players[id]; if (t) t.cursed = true; }
  if (n.effect === 'protect' && !malfunctioning(p)) for (const id of st.choice) { const t = g.players[id]; if (t) t.protected = true; }
  if (st.roleId === 'hollow' && st.choice.length > 1 && !g.debtorNight) p.hollowUsed = true;
}

function minionInfo(g: Game) {
  const ps = seatList(g);
  return { demon: ps.filter((p) => roleOf(g, p.role).team === 'demon' && p.role), minions: ps.filter((p) => roleOf(g, p.role).team === 'minion' && p.role) };
}
function sendMinionInfo(g: Game, at: number) {
  const { demon, minions } = minionInfo(g);
  for (const m of minions) {
    const others = minions.filter((x) => x !== m).map((x) => x.name);
    const demons = demon.map((d) => d.name);
    m.evilInfo = { ...(m.evilInfo ?? {}), demon: demons, minions: others };
    msg(g, m.pid, others.length ? L('evilTeamDemonMinions', { demon: demons, minions: others }) : L('evilTeamDemon', { demon: demons }), at);
  }
}
function sendDemonInfo(g: Game, at: number) {
  const { demon, minions } = minionInfo(g);
  const bluffs = g.bluffs.map((id) => roleRef(roleOf(g, id)) as RoleRef);
  for (const d of demon) {
    d.evilInfo = { minions: minions.map((x) => x.name), bluffs };
    msg(g, d.pid, L('demonInfo', { minions: minions.length ? minions.map((x) => x.name) : L('none'), bluffs }), at);
  }
}

// Proposed deaths at dawn. Ability flags used here (Sentinel, Lucky One) are spent when the day starts.
function computeDawn(g: Game) {
  const kills: string[] = [];
  const notes: Msg[] = [];
  const used: Dawn['used'] = [];
  let sentinel = false;
  for (const st of g.steps) {
    if (st.kind !== 'role' || !st.choice.length) continue;
    const { p, n } = stepDef(g, st);
    if (!p || n.effect !== 'kill') continue;
    if (malfunctioning(p)) { notes.push(L('dawnDemonCursed', { name: p.name })); continue; }
    for (const id of st.choice) {
      const t = g.players[id];
      if (!t) continue;
      if (!t.alive) { notes.push(L('dawnAlreadyDead', { name: t.name })); continue; }
      if (t.protected) { notes.push(L('dawnProtected', { name: t.name })); continue; }
      if (t.role === 'sentinel' && !t.sentinelUsed && !t.cursed && !used.some((u) => u.pid === t.pid)) {
        used.push({ pid: t.pid, flag: 'sentinelUsed' }); sentinel = true;
        notes.push(L('dawnSentinel', { name: t.name })); continue;
      }
      if (t.role === 'lucky' && !t.luckyUsed && !malfunctioning(t) && !used.some((u) => u.pid === t.pid)) {
        used.push({ pid: t.pid, flag: 'luckyUsed' });
        notes.push(L('dawnLucky', { name: t.name })); continue;
      }
      kills.push(id);
    }
  }
  g.dawn = { deaths: sentinel ? [] : [...new Set(kills)], notes, used, sentinel };
}

const CAUSES = { night: 'causeNight', Hothead: 'causeHothead', exiled: 'causeExiled', executed: 'causeExecuted', duel: 'causeDuel', Storyteller: 'causeStoryteller' } as const;
function killPlayer(g: Game, id: string, cause: keyof typeof CAUSES, at: number) {
  const p = g.players[id];
  if (!p || !p.alive) return;
  const aliveBefore = alivePlayers(g).length;
  p.alive = false;
  log(g, L('died', { name: p.name, cause: L(CAUSES[cause]) }), at);
  if (p.role === 'witness') {
    const evil = seatList(g).filter((x) => isEvil(g, x) && x.role !== 'mimic');
    const target = p.cursed ? pick(g, seatList(g).filter((x) => x.pid !== id)) : pick(g, evil);
    if (target) { msg(g, id, L('witness', { name: target.name }), at); log(g, L('witnessLog', { a: p.name, b: target.name }), at); }
  }
  if (roleOf(g, p.role).team === 'demon' && p.role) {
    const heir = seatList(g).find((x) => x.role === 'heir' && x.alive && !x.cursed);
    if (heir && aliveBefore >= 5) {
      heir.role = p.role;
      const r = roleOf(g, p.role);
      msg(g, heir.pid, L('heirMsg', { role: roleRef(r), ability: abilityRef(r) }), at);
      log(g, L('heirLog', { name: heir.name, role: roleRef(r) }), at);
    }
  }
  checkWin(g, at);
}

function checkWin(g: Game, at: number) {
  if (g.winner) return;
  if (!seatList(g).some((p) => p.alive && p.role && roleOf(g, p.role).team === 'demon')) return endGame(g, 'good', L('demonDead'), at);
  // Travellers don't count towards "two players alive".
  if (alivePlayers(g).filter((p) => !isTraveller(g, p)).length <= 2) endGame(g, 'evil', L('twoRemain'), at);
}

function endGame(g: Game, side: 'good' | 'evil' | 'none', why: Msg, at: number) {
  g.winner = side; g.phase = 'over';
  g.announce = L(side === 'good' ? 'goodWins' : side === 'evil' ? 'evilWins' : 'noWinner', { why: why as Param });
  for (const p of seatList(g)) p.prompt = null;
  g.vote = null;
  log(g, g.announce, at);
  const lines: Msg[] = [];
  for (const p of seatList(g)) {
    lines.push('\n', p.fakeRole
      ? L('revealThought', { name: p.name, role: roleRef(roleOf(g, p.role)), fake: roleRef(roleOf(g, p.fakeRole)) })
      : L('revealLine', { name: p.name, role: roleRef(roleOf(g, p.role)) }));
  }
  msgAll(g, [g.announce, ...lines], at);
}

function startDay(g: Game, at: number) {
  if (g.day >= DAY_CAP) { endGame(g, 'none', L('dayCap'), at); return; }
  if (!g.dawn) computeDawn(g);
  const dawn = g.dawn as Dawn;
  for (const u of dawn.used) { const p = g.players[u.pid]; if (p) p[u.flag] = true; }
  const died = dawn.deaths.slice();
  g.phase = 'day'; g.day += 1;
  for (const p of seatList(g)) { p.prompt = null; p.nominated = false; p.wasNominated = false; p.protected = false; }
  g.nominations = []; g.vote = null; g.block = null; g.executedToday = null; g.debtorNight = false; g.nomsOpen = false; g.highest = 0;
  g.requests = []; g.exiledToday = []; g.dawn = null;
  g.announce = died.length ? L('dayDied', { n: g.day, names: died.map((id) => pname(g, id)) }) : L('dayNoDeath', { n: g.day });
  msgAll(g, g.announce, at);
  log(g, g.announce, at);
  for (const id of died) killPlayer(g, id, 'night', at);
}

// ---------- day ----------
export function nominationProblem(g: Game, nominator: string, nominee: string): Msg | null {
  const a = g.players[nominator]; const b = g.players[nominee];
  if (!a || !b || !g.seats.includes(nominator) || !g.seats.includes(nominee)) return L('unknownPlayer');
  if (!a.alive) return L('deadCannotNominate', { name: a.name });
  if (!b.alive) return L('deadCannotBeNominated', { name: b.name });
  if (a.nominated) return L('alreadyNominated', { name: a.name });
  if (b.wasNominated) return L('wasNominated', { name: b.name });
  if (g.vote) return L('voteInProgress');
  return null;
}
function openVote(g: Game, nominator: string, nominee: string, at: number): GameError | undefined {
  if (nominationProblem(g, nominator, nominee)) return 'refused';
  const a = g.players[nominator] as PlayerState; const b = g.players[nominee] as PlayerState;
  a.nominated = true; b.wasNominated = true;
  g.requests = g.requests.filter((r) => !(r.kind === 'nominate' && r.pid === nominator));
  // Other requests to nominate the same player can no longer be accepted: drop them and tell the asker.
  for (const r of g.requests.filter((x) => x.kind === 'nominate' && x.target === nominee)) msg(g, r.pid, L('requestSuperseded', { name: b.name }), at);
  g.requests = g.requests.filter((r) => !(r.kind === 'nominate' && r.target === nominee));
  log(g, L('nominates', { a: a.name, b: b.name }), at);
  if (a.role === 'hothead' && !a.cursed && !isEvil(g, b)) killPlayer(g, a.pid, 'Hothead', at);
  if (g.winner) return undefined;
  g.vote = { kind: 'execute', nominator, nominee, votes: {}, open: true };
  g.announce = L('voteNow', { a: a.name, b: b.name, n: threshold(g) });
  return undefined;
}
// Exile (Travellers only): any player, alive or dead, may call for it. It is not a vote: nobody spends a
// ghost vote, and it never counts as the day's execution. Each Traveller once per day.
export function exileProblem(g: Game, target: string): Msg | null {
  const t = g.players[target];
  if (!t || !g.seats.includes(target) || !isTraveller(g, t)) return L('onlyTravellers');
  if (!t.alive) return L('alreadyDead', { name: t.name });
  if (g.exiledToday.includes(target)) return L('alreadyExileCalled', { name: t.name });
  if (g.vote) return L('voteInProgress');
  return null;
}
function openExile(g: Game, caller: string | null, target: string, at: number): GameError | undefined {
  if (exileProblem(g, target)) return 'refused';
  if (caller && !g.seats.includes(caller)) return 'unknown_player';
  g.exiledToday.push(target);
  g.requests = g.requests.filter((r) => !(r.kind === 'exile' && r.target === target));
  g.vote = { kind: 'exile', nominator: caller, nominee: target, votes: {}, open: true };
  g.announce = caller
    ? L('exileCall', { a: pname(g, caller), b: pname(g, target), n: exileThreshold(g) })
    : L('exileOpen', { b: pname(g, target), n: exileThreshold(g) });
  log(g, g.announce, at);
  return undefined;
}
function closeExile(g: Game, v: Vote, at: number) {
  const n = Object.entries(v.votes).filter(([id, yes]) => yes && g.seats.includes(id)).length;
  const need = exileThreshold(g);
  const t = g.players[v.nominee] as PlayerState;
  g.vote = null;
  if (n >= need) {
    g.announce = L('exiled', { name: t.name, n, need });
    t.exiled = true;
    msgAll(g, g.announce, at); log(g, g.announce, at);
    killPlayer(g, t.pid, 'exiled', at);
  } else {
    g.announce = L('exileFailed', { name: t.name, n, need });
    msgAll(g, g.announce, at); log(g, g.announce, at);
  }
}
function closeVote(g: Game, at: number) {
  const v = g.vote as Vote;
  if (v.kind === 'exile') { closeExile(g, v, at); return; }
  let count = 0;
  const voters: string[] = [];
  for (const [id, yes] of Object.entries(v.votes)) {
    const p = g.players[id];
    if (!yes || !p || !canVote(g, p)) continue;
    if (!p.alive) p.ghostVote = false; // spending the ghost vote
    count += voteWeight(p); voters.push(p.name);
  }
  const need = threshold(g);
  g.nominations.push({ nominator: v.nominator, nominee: v.nominee, votes: count, voters });
  const best = g.highest;
  let result: MsgNode;
  if (count >= need && count > best) { g.block = { pid: v.nominee, votes: count }; g.highest = count; result = L('onBlock', { name: pname(g, v.nominee), n: count }); }
  else if (count >= need && count === best) { g.block = null; result = L('tie', { n: count }); }
  else result = count < need ? L('notEnough', { n: count, need }) : L('notEnoughBeat', { n: count, best });
  log(g, [L('voteLog', { name: pname(g, v.nominee), n: count, voters: voters.length ? voters : L('none') }), result], at);
  g.announce = result;
  msgAll(g, [L('voteMsg', { name: pname(g, v.nominee), n: count }), result], at);
  g.vote = null;
}

// mode: 'kill' = executed and dies; 'survive' = executed but an ability keeps them alive; 'none' = no execution.
function endDay(g: Game, mode: 'kill' | 'survive' | 'none', at: number) {
  g.nomsOpen = false;
  const block = g.block ? g.players[g.block.pid] : undefined;
  if (block && mode !== 'none') {
    g.executedToday = block.pid; g.lastExecuted = block.pid;
    if (block.role === 'debtor' && !malfunctioning(block)) { g.debtorNight = true; log(g, L('debtor'), at); }
    const lucky = mode === 'kill' && block.alive && block.role === 'lucky' && !block.luckyUsed && !malfunctioning(block);
    if (lucky) block.luckyUsed = true;
    if (mode === 'survive' || lucky) {
      msgAll(g, L('executedSurvives', { name: block.name }), at);
      log(g, L('executedSurvivesLog', { name: block.name }), at);
    } else {
      msgAll(g, L('executed', { name: block.name }), at);
      killPlayer(g, block.pid, 'executed', at);
    }
  } else {
    g.lastExecuted = null;
    msgAll(g, L('noExecution'), at);
    log(g, L('noExecutionLog'), at);
  }
  g.highest = 0; g.block = null;
  if (!g.winner) startNight(g, at);
}

function resolveDuel(g: Game, requestId: number, kill: boolean, at: number): GameError | undefined {
  const i = g.requests.findIndex((r) => r.id === requestId && r.kind === 'duel');
  const r = g.requests[i];
  if (!r) return 'no_request';
  const p = g.players[r.pid]; const t = g.players[r.target];
  g.requests.splice(i, 1);
  if (!p || !t) return 'unknown_player';
  p.duelUsed = true;
  msgAll(g, L(kill ? 'duelDies' : 'duelNothing', { a: p.name, b: t.name }), at);
  log(g, L(kill ? 'duelLogDies' : 'duelLogNothing', { a: p.name, b: t.name }), at);
  if (kill) killPlayer(g, t.pid, 'duel', at);
  return undefined;
}

// ---------- players joining and leaving ----------
function join(g: Game, name: string, kind: PlayerState['kind']): { error?: GameError; pid?: string } {
  if (kind === 'agent' && !g.agentsAllowed) return { error: 'agents_disabled' };
  if (Object.keys(g.players).length >= MAX_PLAYERS) return { error: 'room_full' };
  if (!g.locked && g.seats.length >= MAX_SEATS) return { error: 'room_full' };
  const id = `p${g.nextPid++}`;
  // Joining a game in progress is allowed: the Storyteller may seat them as a Traveller.
  g.players[id] = newPlayer(id, name, kind, g.locked);
  if (!g.locked) { g.seats.push(id); g.dealt = false; } else g.pending.push(id);
  return { pid: id };
}
function remove(g: Game, id: string) {
  delete g.players[id];
  g.seats = g.seats.filter((x) => x !== id);
  g.travellerPids = g.travellerPids.filter((x) => x !== id);
  g.pending = g.pending.filter((x) => x !== id);
  g.requests = g.requests.filter((r) => r.pid !== id && r.target !== id);
}

// ---------- the Storyteller's commands ----------
function seated(g: Game, id: string) { return g.seats.includes(id) ? g.players[id] : undefined; }
function stepByKey(g: Game, key: string) { return g.steps.find((x) => x.key === key); }

function host(g: Game, a: HostCommand & { at: number }): Result | GameError | undefined {
  const at = a.at;
  const lobbyOnly = ['kick', 'seat_move', 'toggle_traveller', 'set_selection', 'random_selection', 'set_script', 'deal', 'start_game'];
  if (g.phase === 'over' && !['new_game', 'set_agents', 'set_player', 'private_message', 'broadcast', 'toggle_fabled', 'set_ghost_votes'].includes(a.type)) return 'game_over';
  if (g.locked && lobbyOnly.includes(a.type) && !(a.type === 'kick' && g.pending.includes(a.pid))) return 'game_started';
  switch (a.type) {
    case 'set_agents': g.agentsAllowed = a.allowed; return undefined;
    case 'kick': {
      if (!g.players[a.pid]) return 'unknown_player';
      remove(g, a.pid);
      if (!g.locked) g.dealt = false;
      return { game: g, removed: [a.pid] };
    }
    case 'seat_move': {
      const i = g.seats.indexOf(a.pid);
      if (i < 0) return 'unknown_player';
      const to = Math.min(g.seats.length - 1, a.to);
      g.seats.splice(i, 1); g.seats.splice(to, 0, a.pid);
      return undefined;
    }
    case 'toggle_traveller': {
      if (!seated(g, a.pid)) return 'unknown_player';
      if (!g.travellerPids.includes(a.pid) && g.travellerPids.length >= MAX_TRAVELLERS) return 'seats_full';
      g.travellerPids = g.travellerPids.includes(a.pid) ? g.travellerPids.filter((x) => x !== a.pid) : [...g.travellerPids, a.pid];
      g.dealt = false;
      return undefined;
    }
    case 'set_selection': {
      const ids = new Set(coreRoles(g).map((r) => r.id));
      if (new Set(a.ids).size !== a.ids.length || a.ids.some((id) => !ids.has(id))) return 'bad_selection';
      g.selection = a.ids.slice();
      return undefined;
    }
    case 'random_selection': randomSelection(g); return undefined;
    case 'set_script': {
      g.script = a.script; g.selection = []; g.dealt = false; g.bluffs = [];
      for (const id of g.seats) { const p = g.players[id]; if (p) g.players[id] = { ...resetPlayer(p, true), alignment: g.travellerPids.includes(id) ? p.alignment : null }; }
      // Jinxed pairs on the script bring the Djinn into play.
      g.fabledOn = a.script?.jinxes.length && a.script.fabled.some((r) => r.id === 'djinn') ? ['djinn'] : [];
      log(g, a.script ? L('scriptImported', { name: a.script.name, n: a.script.roles.length }) : L('builtinSet'), at);
      return undefined;
    }
    case 'deal': return deal(g);
    case 'toggle_fabled': {
      if (!scriptFabled(g).some((r) => r.id === a.id)) return 'bad_role';
      if (g.fabledOn.includes(a.id)) g.fabledOn = g.fabledOn.filter((x) => x !== a.id);
      else {
        g.fabledOn.push(a.id);
        if (g.locked) { const r = roleOf(g, a.id); msgAll(g, L('fabledAdded', { role: roleRef(r) }), at); log(g, L('fabledAddedLog', { role: roleRef(r) }), at); }
      }
      return undefined;
    }
    case 'set_ghost_votes': g.ghostVotes = a.on; log(g, L(a.on ? 'ghostOn' : 'ghostOff'), at); return undefined;
    case 'start_game': return startGame(g, at);
    case 'seat_traveller': {
      const p = g.players[a.pid];
      if (!p || !g.pending.includes(a.pid)) return 'not_pending';
      if (!g.locked) return 'not_started';
      if (!scriptTravellers(g).some((r) => r.id === a.role)) return 'bad_role';
      if (g.seats.length >= MAX_SEATS || g.travellerPids.length >= MAX_TRAVELLERS) return 'seats_full';
      g.pending = g.pending.filter((x) => x !== a.pid);
      if (!g.travellerPids.includes(a.pid)) g.travellerPids.push(a.pid);
      const seatedPlayer: PlayerState = { ...resetPlayer(p, true), role: a.role, alignment: a.alignment };
      g.players[a.pid] = seatedPlayer;
      const i = a.after ? g.seats.indexOf(a.after) : -1;
      if (i >= 0) g.seats.splice(i + 1, 0, a.pid); else g.seats.push(a.pid);
      announceTravellers(g, [seatedPlayer], at);
      return undefined;
    }
    case 'set_player': {
      const p = seated(g, a.pid);
      if (!p) return 'unknown_player';
      const known = new Set(allRoles(g).map((r) => r.id));
      if ((a.role && !known.has(a.role)) || (a.fakeRole && !known.has(a.fakeRole))) return 'bad_role';
      if (a.role !== undefined) {
        const was = p.role;
        p.role = a.role;
        if (was === 'sleepwalker' && p.role !== 'sleepwalker') p.fakeRole = null;
        if (p.role === 'sleepwalker' && !p.fakeRole) p.fakeRole = coreRoles(g).find((r) => r.team === 'townsfolk' && !seatList(g).some((x) => x.role === r.id))?.id ?? null;
        if (g.locked && p.role) {
          const r = roleOf(g, shownRole(p));
          msg(g, p.pid, L('charNow', { role: roleRef(r), ability: abilityRef(r) }), at);
          log(g, L('charNowLog', { name: p.name, role: roleRef(roleOf(g, p.role)) }), at);
        }
      }
      if (a.fakeRole !== undefined) p.fakeRole = a.fakeRole;
      if (a.alignment !== undefined) {
        p.alignment = a.alignment;
        if (g.locked) log(g, L('alignNowLog', { name: p.name, align: L(isEvil(g, p) ? 'evil' : 'good') }), at);
      }
      return undefined;
    }
    case 'set_flag': { const p = seated(g, a.pid); if (!p) return 'unknown_player'; p[a.flag] = a.value; return undefined; }
    case 'set_alive': {
      const p = seated(g, a.pid);
      if (!p) return 'unknown_player';
      if (!g.locked) return 'not_started';
      if (!a.alive) killPlayer(g, p.pid, 'Storyteller', at);
      else if (!p.alive) { p.alive = true; p.ghostVote = true; log(g, L('revived', { name: p.name }), at); }
      return undefined;
    }
    case 'set_reminders': { const p = seated(g, a.pid); if (!p) return 'unknown_player'; p.reminders = [...new Set(a.reminders)]; return undefined; }
    case 'private_message': { if (!g.players[a.pid]) return 'unknown_player'; msg(g, a.pid, a.text, at); return undefined; }
    case 'broadcast': msgAll(g, `📣 ${a.text}`, at); return undefined;
    case 'send_minion_info':
    case 'send_demon_info': {
      const st = g.steps[g.stepIdx];
      if (g.phase !== 'night') return 'not_night';
      if (!st || st.kind !== (a.type === 'send_minion_info' ? 'minion_info' : 'demon_info')) return 'bad_step';
      if (a.type === 'send_minion_info') sendMinionInfo(g, at); else sendDemonInfo(g, at);
      st.status = 'answered';
      g.stepIdx += 1; enterStep(g);
      return undefined;
    }
    case 'prompt': {
      if (g.phase !== 'night') return 'not_night';
      const st = stepByKey(g, a.key);
      if (!st || st.kind !== 'role' || stepDef(g, st).max === 0) return 'bad_step';
      promptPlayer(g, st);
      return undefined;
    }
    case 'host_choose': {
      if (g.phase !== 'night') return 'not_night';
      const st = stepByKey(g, a.key);
      if (!st || st.kind !== 'role') return 'bad_step';
      if (!seated(g, a.pid)) return 'unknown_player';
      const max = stepDef(g, st).max || 1;
      if (st.choice.includes(a.pid)) st.choice = st.choice.filter((x) => x !== a.pid);
      else { st.choice = [...st.choice, a.pid]; if (st.choice.length > max) st.choice.shift(); }
      st.status = 'answered';
      const p = g.players[st.pid ?? ''];
      if (p?.prompt?.step === st.key) p.prompt = null;
      refreshSuggestion(g, st);
      return undefined;
    }
    case 'set_choose': {
      if (g.phase !== 'night') return 'not_night';
      const st = stepByKey(g, a.key);
      if (!st || st.kind !== 'role') return 'bad_step';
      st.chooseN = a.n; st.choice = st.choice.slice(0, a.n);
      refreshSuggestion(g, st);
      return undefined;
    }
    case 'send_info': {
      if (g.phase !== 'night') return 'not_night';
      const st = stepByKey(g, a.key);
      if (!st || st.kind !== 'role' || !st.pid) return 'bad_step';
      msg(g, st.pid, `🌙 ${a.text}`, at);
      st.sent = a.text;
      log(g, L('infoLog', { name: pname(g, st.pid), role: roleRef(roleOf(g, st.roleId)), text: a.text }), at);
      return undefined;
    }
    case 'next_step': {
      if (g.phase !== 'night') return 'not_night';
      const cur = g.steps[g.stepIdx];
      if (cur?.kind === 'role') {
        applyImmediateEffects(g, cur);
        const p = g.players[cur.pid ?? ''];
        if (p?.prompt?.step === cur.key) p.prompt = null;
      }
      g.stepIdx = Math.min(g.steps.length - 1, g.stepIdx + 1);
      enterStep(g);
      return undefined;
    }
    case 'prev_step': if (g.phase !== 'night') return 'not_night'; g.stepIdx = Math.max(0, g.stepIdx - 1); enterStep(g); return undefined;
    case 'goto_step': {
      if (g.phase !== 'night') return 'not_night';
      if (a.index >= g.steps.length) return 'bad_step';
      g.stepIdx = a.index; enterStep(g);
      return undefined;
    }
    case 'toggle_death': {
      if (g.phase !== 'night' || !g.dawn) return 'not_night';
      const p = seated(g, a.pid);
      if (!p || !p.alive) return 'unknown_player';
      g.dawn.deaths = g.dawn.deaths.includes(a.pid) ? g.dawn.deaths.filter((x) => x !== a.pid) : [...g.dawn.deaths, a.pid];
      return undefined;
    }
    case 'start_day': if (g.phase !== 'night') return 'not_night'; startDay(g, at); return undefined;
    case 'force_day': if (!g.locked) return 'not_started'; startDay(g, at); return undefined;
    case 'force_night': if (!g.locked) return 'not_started'; g.vote = null; g.block = null; g.highest = 0; startNight(g, at); return undefined;
    case 'toggle_noms': {
      if (g.phase !== 'day') return 'not_day';
      if (g.vote) return 'vote_open';
      g.nomsOpen = !g.nomsOpen;
      if (!g.nomsOpen) g.requests = g.requests.filter((r) => r.kind !== 'nominate');
      g.announce = L(g.nomsOpen ? 'nomsOpen' : 'nomsClosed');
      msgAll(g, ['📣 ', g.announce], at); log(g, g.announce, at);
      return undefined;
    }
    case 'accept_request': {
      if (g.phase !== 'day') return 'not_day';
      const r = g.requests.find((x) => x.id === a.id);
      if (!r || r.kind === 'duel') return 'no_request';
      return r.kind === 'nominate' ? openVote(g, r.pid, r.target, at) : openExile(g, r.pid, r.target, at);
    }
    case 'drop_request': {
      const r = g.requests.find((x) => x.id === a.id);
      if (!r) return 'no_request';
      g.requests = g.requests.filter((x) => x.id !== a.id);
      msg(g, r.pid, L('requestDeclined'), at);
      return undefined;
    }
    case 'open_vote': if (g.phase !== 'day') return 'not_day'; return openVote(g, a.nominator, a.nominee, at);
    case 'open_exile': if (g.phase !== 'day') return 'not_day'; return openExile(g, a.caller, a.target, at);
    case 'host_vote': {
      if (!g.vote) return 'no_vote';
      const p = seated(g, a.pid);
      if (!p || !canVoteOn(g, p, g.vote)) return 'refused';
      g.vote.votes[a.pid] = a.yes;
      return undefined;
    }
    case 'cancel_vote': {
      const v = g.vote;
      if (!v) return 'no_vote';
      if (v.kind === 'exile') g.exiledToday = g.exiledToday.filter((x) => x !== v.nominee);
      else {
        const nominator = g.players[v.nominator ?? '']; const nominee = g.players[v.nominee];
        if (nominator) nominator.nominated = false;
        if (nominee) nominee.wasNominated = false;
      }
      g.vote = null; g.announce = L('voteCancelled');
      return undefined;
    }
    case 'close_vote': if (!g.vote) return 'no_vote'; closeVote(g, at); return undefined;
    case 'resolve_duel': if (g.phase !== 'day') return 'not_day'; return resolveDuel(g, a.id, a.kill, at);
    case 'end_day': if (g.phase !== 'day') return 'not_day'; if (g.vote) return 'vote_open'; endDay(g, a.mode, at); return undefined;
    case 'declare_winner': if (!g.locked) return 'not_started'; endGame(g, a.side, L('stDecision'), at); return undefined;
    case 'new_game': {
      const keep = { script: g.script, ghostVotes: g.ghostVotes, fabledOn: g.fabledOn, agentsAllowed: g.agentsAllowed, rng: g.rng, nextPid: g.nextPid, revision: g.revision };
      const order = [...g.seats, ...g.pending].slice(0, MAX_SEATS);
      const players = Object.fromEntries(order.map((id) => {
        const p = g.players[id] as PlayerState;
        return [id, { ...newPlayer(id, p.name, p.kind, false), left: p.left }];
      }));
      const removed = Object.keys(g.players).filter((id) => !order.includes(id));
      Object.assign(g, createGame(keep.rng, keep.agentsAllowed), keep, { seats: order, players });
      return { game: g, removed };
    }
  }
}

// ---------- a player's own intents ----------
function player(g: Game, id: string, a: PlayerCommand & { at: number }): GameError | undefined {
  const at = a.at;
  const p = g.players[id];
  if (!p) return 'unknown_player';
  if (g.phase === 'over') return 'game_over';
  if (!g.seats.includes(id)) return 'not_started';
  switch (a.type) {
    case 'answer': {
      if (!p.prompt || p.prompt.id !== a.promptId) return 'no_prompt';
      const targets = [...new Set(a.targets)].filter((x) => g.seats.includes(x));
      if (targets.length !== a.targets.length || targets.length < p.prompt.min || targets.length > p.prompt.max) return 'bad_targets';
      if (p.prompt.notSelf && targets.includes(id)) return 'bad_targets';
      const st = stepByKey(g, p.prompt.step);
      if (st) {
        st.choice = targets; st.status = 'answered'; applyImmediateEffects(g, st); refreshSuggestion(g, st);
        // The Storyteller's log keeps every night choice, so a night can be reconstructed afterwards.
        log(g, L('choiceLog', { name: p.name, role: roleRef(roleOf(g, st.roleId)), names: targets.map((x) => pname(g, x)).join(', ') }), at);
      }
      p.prompt = null;
      return undefined;
    }
    case 'nominate': {
      if (g.phase !== 'day') return 'not_day';
      if (!g.nomsOpen) { msg(g, id, L('nomsNotOpen'), at); return undefined; }
      const problem = nominationProblem(g, id, a.target);
      if (problem) { msg(g, id, [L('nomRefused'), problem], at); return undefined; }
      g.requests = g.requests.filter((r) => r.pid !== id || r.kind !== 'nominate');
      g.requests.push({ id: g.requestSeq++, kind: 'nominate', pid: id, target: a.target, ts: at });
      return undefined;
    }
    case 'vote': {
      if (!g.vote || !g.vote.open) return 'no_vote';
      if (!canVoteOn(g, p, g.vote)) return 'refused'; // dead without a ghost vote
      g.vote.votes[id] = a.yes;
      return undefined;
    }
    case 'exile': {
      if (g.phase !== 'day') return 'not_day';
      const problem = exileProblem(g, a.target);
      if (problem) { msg(g, id, [L('exileRefused'), problem], at); return undefined; }
      if (!g.requests.some((r) => r.kind === 'exile' && r.target === a.target)) g.requests.push({ id: g.requestSeq++, kind: 'exile', pid: id, target: a.target, ts: at });
      return undefined;
    }
    case 'duel': {
      if (g.phase !== 'day') return 'not_day';
      // Only a player who believes they are the Duelist has the button; the engine refuses anyone else too.
      if (p.duelUsed || !p.alive || shownRole(p) !== 'duelist') return 'refused';
      if (!g.seats.includes(a.target) || a.target === id) return 'bad_targets';
      g.requests = g.requests.filter((r) => !(r.kind === 'duel' && r.pid === id));
      g.requests.push({ id: g.requestSeq++, kind: 'duel', pid: id, target: a.target, ts: at });
      return undefined;
    }
    case 'cancel_request': g.requests = g.requests.filter((r) => r.pid !== id); return undefined;
  }
}

// ---------- entry point ----------
export function applyAction(game: Game, action: Action): Result {
  const g = structuredClone(game);
  let error: GameError | undefined;
  let result: Result | undefined;
  if (action.type === 'join') {
    const joined = join(g, action.name, action.kind);
    if (joined.error) return { game, error: joined.error };
    g.revision += 1;
    return { game: g, joined: joined.pid };
  }
  if (action.type === 'leave') {
    const p = g.players[action.pid];
    if (!p) return { game, error: 'unknown_player' };
    // Before the game the seat goes; during the game it stays for the Storyteller to run.
    if (!g.locked || g.pending.includes(action.pid)) { remove(g, action.pid); if (!g.locked) g.dealt = false; }
    else p.left = true;
    g.revision += 1;
    return { game: g, removed: [action.pid] };
  }
  if (action.by === 'host') {
    const out = host(g, action as HostCommand & { at: number });
    if (typeof out === 'string') error = out; else result = out;
  } else error = player(g, action.by, action as PlayerCommand & { at: number });
  if (error) return { game, error };
  g.revision += 1;
  return { ...(result ?? {}), game: g };
}

export function replay(seed: number, agentsAllowed: boolean, actions: Action[]) {
  let g = createGame(seed, agentsAllowed);
  for (const action of actions) g = applyAction(g, action).game;
  return g;
}
