// Script import. Accepts the official Script Tool format (see public/official/script-schema.json) and
// older community formats:
//   [ { "id": "_meta", name, author, almanac, bootlegger[], firstNight[], otherNight[] },
//     "officialid",                 // resolved from the character library
//     { "id": "officialid" },       // deprecated object form
//     { id, name, team, ability, firstNight, otherNight, ...Reminder, reminders, remindersGlobal, setup, jinxes } ]
// The library holds the Storyteller's data files: a character list, optionally a night sheet
// ({ firstNight: [ids & markers], otherNight: [...] }) and a jinx list ([{ id, jinx: [{ id, reason }] }]).
// Runs on the Storyteller's device; the server validates the parsed result (NFR-GAME-2).
import { BASE_ROLES, BASE_TRAVELLERS, CORE_TEAMS, TEAM_ICON } from './roles';
import { teams, type Jinx, type NightDef, type Role, type Script, type Team } from './schema';

export type ScriptErrorCode = 'not_json' | 'not_script' | 'no_characters' | 'need_library' | 'not_library';
export class ScriptError extends Error {
  constructor(readonly code: ScriptErrorCode) { super(code); }
}

export interface Library {
  roles: Record<string, unknown>[];
  nightsheet: { firstNight: string[]; otherNight: string[] } | null;
  jinxes: Record<string, { id: string; reason: string }[]>;
  source?: 'official' | 'own';
  at?: number;
}

const MARKERS = ['dusk', 'minioninfo', 'demoninfo', 'dawn'] as const;
const WORDS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4 };
export const normId = (value: unknown) => String(value ?? '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 40);
export const normTeam = (value: unknown) => { const x = String(value ?? '').toLowerCase(); return x === 'traveler' ? 'traveller' : x; };
const cut = (value: unknown, max: number) => String(value ?? '').slice(0, max);
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isTeam = (value: string): value is Team => (teams as readonly string[]).includes(value);

export function guessChoose(ability: string) {
  const match = ability.match(/choose (a|an|one|two|three|four|\d+) (?:[a-z]+ ){0,2}players?/i);
  if (!match?.[1]) return 0;
  const word = match[1].toLowerCase();
  return Math.min(4, WORDS[word] ?? (Number(word) || 0));
}

function asJson(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  try { return JSON.parse(value); } catch { throw new ScriptError('not_json'); }
}

// Figures out what kind of data file this is: a character list, a night sheet, a jinx list, or a script.
export function detect(json: unknown) {
  const data = asJson(json);
  if (isObject(data) && Array.isArray(data.firstNight) && Array.isArray(data.otherNight)) return { kind: 'nightsheet' as const, data };
  const list: unknown[] = Array.isArray(data) ? data : isObject(data) ? Object.values(data) : [];
  if (list.length && list.every((x) => isObject(x) && x.id && (Array.isArray(x.jinx) || Array.isArray(x.hatred)))) return { kind: 'jinxes' as const, data: list as Record<string, unknown>[] };
  const meta = list.find((x) => isObject(x) && x.id === '_meta');
  const roleObjects = list.filter((x): x is Record<string, unknown> => isObject(x) && !!x.id && !!x.name && !!x.team);
  if (!meta && roleObjects.length && roleObjects.length >= list.length * 0.8) return { kind: 'roles' as const, data: roleObjects };
  return { kind: 'script' as const, data: list };
}

export function parseLibrary(json: unknown) {
  const found = detect(json);
  if (found.kind === 'roles') return { kind: 'roles' as const, data: found.data.map((x) => ({ ...x, id: normId(x.id), team: normTeam(x.team) })) };
  if (found.kind === 'nightsheet') {
    const sheet = found.data as { firstNight: unknown[]; otherNight: unknown[] };
    return { kind: 'nightsheet' as const, data: { firstNight: sheet.firstNight.map(normId), otherNight: sheet.otherNight.map(normId) } };
  }
  if (found.kind === 'jinxes') {
    const map: Library['jinxes'] = {};
    for (const entry of found.data) {
      const list = (Array.isArray(entry.jinx) ? entry.jinx : Array.isArray(entry.hatred) ? entry.hatred : []) as unknown[];
      map[normId(entry.id)] = list.filter(isObject).map((j) => ({ id: normId(j.id), reason: cut(j.reason, 600) }));
    }
    return { kind: 'jinxes' as const, data: map };
  }
  throw new ScriptError('not_library');
}

// Character art: the character's own "image" (a URL or a list [good, evil, …]); otherwise, for characters
// from the official list (they carry an "edition"), the icon The Pandemonium Institute publishes for it,
// read from this app's bundled copy (public/official, NFR-GAME-3).
export const OFFICIAL_SITE = 'https://release.botc.app/';
function imageOf(def: Record<string, unknown>, id: string, teamName: string) {
  const own = (Array.isArray(def.image) ? def.image : def.image ? [def.image] : []).map(String).filter((u) => /^https?:\/\/[^\s"'<>]+$/.test(u) && u.length <= 500);
  if (own.length) return own.slice(0, 4);
  const edition = typeof def.edition === 'string' && /^[a-z0-9]+$/.test(def.edition) ? def.edition : '';
  if (!edition) return [];
  const base = `${OFFICIAL_SITE}resources/characters/${edition}/${id}`;
  return teamName === 'fabled' || teamName === 'loric' ? [`${base}.webp`] : [`${base}_g.webp`, `${base}_e.webp`];
}

type OrderOf = (id: string, num: number, first: boolean) => number | null;
function toRole(def: Record<string, unknown>, orderOf: OrderOf): Role {
  const teamName = normTeam(def.team);
  const ability = cut(def.ability, 600);
  const id = normId(def.id);
  const choose = guessChoose(ability);
  const role: Role = {
    id, name: cut(def.name || def.id, 60), team: isTeam(teamName) ? teamName : 'townsfolk', ability,
    icon: isTeam(teamName) ? TEAM_ICON[teamName] : '❔', image: imageOf(def, id, teamName), setup: !!def.setup, imported: true,
    reminders: Array.isArray(def.reminders) ? def.reminders.slice(0, 20).map((x) => cut(x, 60)) : [],
    remindersGlobal: Array.isArray(def.remindersGlobal) ? def.remindersGlobal.slice(0, 20).map((x) => cut(x, 60)) : [],
  };
  const firstOrder = orderOf(id, Number(def.firstNight) || 0, true);
  const otherOrder = orderOf(id, Number(def.otherNight) || 0, false);
  if (firstOrder != null) role.first = { order: firstOrder, choose, reminder: cut(def.firstNightReminder, 600) };
  if (otherOrder != null) {
    const other: NightDef = { order: otherOrder, choose, reminder: cut(def.otherNightReminder, 600) };
    if (teamName === 'demon' && /\bdies?\b/i.test(ability) && choose > 0) other.effect = 'kill';
    role.other = other;
  }
  return role;
}

export function parse(json: unknown, lib: Partial<Library> = {}): Script {
  let data = asJson(json);
  if (!Array.isArray(data) && isObject(data)) data = data.roles ?? data.characters ?? data.script;
  if (!Array.isArray(data)) throw new ScriptError('not_script');
  const libMap: Record<string, Record<string, unknown>> = {};
  for (const def of lib.roles ?? []) if (isObject(def) && def.id && def.name) libMap[normId(def.id)] = def;
  const builtin = new Map([...BASE_ROLES, ...BASE_TRAVELLERS].map((r) => [r.id, r]));

  const out: Script = {
    name: 'Imported script', author: '', almanac: '', bootlegger: [], roles: [], travellers: [], fabled: [],
    missing: [], warnings: [], jinxes: [], markers: { first: {}, other: {} }, source: null,
  };
  if (data.length > 201) out.warnings.push({ code: 'too_many', name: '' });
  const meta = data.find((x): x is Record<string, unknown> => isObject(x) && x.id === '_meta') ?? {};
  out.name = cut(meta.name || out.name, 100);
  out.author = cut(meta.author, 100);
  const almanac = cut(meta.almanac, 500);
  out.almanac = /^https?:\/\/[^\s"'<>]+$/.test(almanac) ? almanac : '';
  out.bootlegger = (Array.isArray(meta.bootlegger) ? meta.bootlegger : []).slice(0, 20).map((x) => cut(x, 600));
  const metaFirst = Array.isArray(meta.firstNight) ? meta.firstNight.map(normId) : null;
  const metaOther = Array.isArray(meta.otherNight) ? meta.otherNight.map(normId) : null;
  const sheet = lib.nightsheet ?? null;

  const defs: (Record<string, unknown> | Role)[] = [];
  const seen = new Set<string>();
  for (const element of data) {
    const rawId = typeof element === 'string' ? element : isObject(element) ? element.id : undefined;
    if (!rawId || rawId === '_meta') continue;
    const key = normId(rawId);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const full = isObject(element) && element.name && element.team && element.ability;
    if (full && libMap[key] && out.warnings.length < 20) out.warnings.push({ code: 'custom_reuses_id', name: cut(element.name, 60) });
    const def = full ? element : libMap[key] ?? builtin.get(key);
    if (!def) { if (out.missing.length < 200) out.missing.push(cut(rawId, 60)); continue; }
    defs.push(def);
  }

  // Night order: the script's own _meta order wins, then the imported night sheet, then the characters' numbers.
  const orderOf: OrderOf = (id, num, first) => {
    const list = first ? metaFirst : metaOther;
    if (list) { const i = list.indexOf(id); return i >= 0 ? (i + 1) * 10 : num > 0 ? 5000 + num : null; }
    const night = sheet && (first ? sheet.firstNight : sheet.otherNight);
    if (night) { const i = night.indexOf(id); if (i >= 0) return (i + 1) * 10; }
    return num > 0 ? num * 10 : null;
  };
  for (const first of [true, false]) {
    const list = (first ? metaFirst : metaOther) ?? (sheet && (first ? sheet.firstNight : sheet.otherNight)) ?? null;
    if (!list) continue;
    for (const marker of MARKERS) { const i = list.indexOf(marker); if (i >= 0) out.markers[first ? 'first' : 'other'][marker] = (i + 1) * 10; }
  }

  for (const def of defs) {
    const parsed = builtinRole(def) ?? toRole(def as Record<string, unknown>, orderOf);
    if (!(teams as readonly string[]).includes(normTeam((def as Record<string, unknown>).team))) {
      if (out.warnings.length < 20) out.warnings.push({ code: 'unknown_team', name: parsed.name });
      continue;
    }
    if ((CORE_TEAMS as readonly string[]).includes(parsed.team)) out.roles.push(parsed);
    else if (parsed.team === 'traveller') out.travellers.push(parsed);
    else out.fabled.push(parsed);
  }
  const total = out.roles.length + out.travellers.length + out.fabled.length;
  if (total > 200) { out.roles = out.roles.slice(0, 200); out.travellers = out.travellers.slice(0, Math.max(0, 200 - out.roles.length)); out.fabled = out.fabled.slice(0, Math.max(0, 200 - out.roles.length - out.travellers.length)); }
  out.travellers = out.travellers.slice(0, 50);
  out.fabled = out.fabled.slice(0, 50);

  // Jinxes between characters on this script (from the characters themselves and the imported jinx list).
  const all = [...out.roles, ...out.travellers, ...out.fabled];
  const byId = new Map(all.map((r) => [r.id, r]));
  const pairs = new Set<string>();
  const addJinx = (a: string, b: string, reason: unknown) => {
    const ra = byId.get(a); const rb = byId.get(b);
    if (!ra || !rb || out.jinxes.length >= 300) return;
    const key = [a, b].sort().join('|');
    if (pairs.has(key)) return;
    pairs.add(key);
    const entry: Jinx = { a, b, aName: ra.name, bName: rb.name, reason: cut(reason, 600) };
    out.jinxes.push(entry);
  };
  for (const def of defs) {
    const list = isObject(def) && Array.isArray((def as Record<string, unknown>).jinxes) ? (def as Record<string, unknown>).jinxes as unknown[] : [];
    for (const j of list) if (isObject(j)) addJinx(normId((def as Record<string, unknown>).id), normId(j.id), j.reason);
  }
  for (const [a, list] of Object.entries(lib.jinxes ?? {})) for (const j of list) addJinx(a, j.id, j.reason);

  if (!out.roles.length) throw new ScriptError(out.missing.length ? 'need_library' : 'no_characters');
  return out;
}

// A built-in Nightfall character listed by id keeps its own mechanics and translated text.
function builtinRole(def: Record<string, unknown> | Role): Role | null {
  return 'imported' in def && def.imported === false && 'icon' in def ? def as Role : null;
}

// Official rule: a script with jinxed pairs has the Djinn in play. Add it from the library when the script doesn't list it.
export function parseWithDjinn(json: unknown, lib: Partial<Library> = {}) {
  const parsed = parse(json, lib);
  if (!parsed.jinxes.length || parsed.fabled.some((r) => r.id === 'djinn') || !(lib.roles ?? []).some((r) => normId(r.id) === 'djinn')) return parsed;
  const data = asJson(json);
  return Array.isArray(data) ? parse([...data, 'djinn'], lib) : parsed;
}
