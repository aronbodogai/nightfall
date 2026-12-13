// Type-checked catalogs (NFR-L10N-1). English is the source; every other language must have exactly the
// same keys, or typecheck fails. The server sends message codes and params; each device renders them in its
// own language (NFR-L10N-2).
import type { Msg, Param, Team } from '../schema';
import en from './en.json';
import hu from './hu.json';

export const languages = ['en', 'hu'] as const;
export type Language = (typeof languages)[number];
export const languageNames: Record<Language, string> = { en: 'English', hu: 'Magyar' };

type Catalog = typeof en;
type Exact<T, Expected> = {
  [K in keyof T]: K extends keyof Expected
    ? T[K] extends string
      ? string
      : T[K] extends readonly unknown[] ? T[K] : Exact<T[K], Expected[K]>
    : never
};
const hungarian: Catalog & Exact<typeof hu, Catalog> = hu;
export const catalogs: Record<Language, Catalog> = { en, hu: hungarian };

export type MsgKey = keyof Catalog['m'];
export type UiKey = keyof Catalog['ui'];
export type ErrorKey = keyof Catalog['errors'];
export type CaptionKey = keyof Catalog['ex'];
export type RuleKey = keyof Catalog['rules'];
type Params = Record<string, string | number>;

export const captions = Object.keys(en.ex) as CaptionKey[];
export const ruleKeys = Object.keys(en.rules) as RuleKey[];

const builtinRoles = en.roles as Record<string, { name: string; ability: string }>;
export const isBuiltinRole = (id: string) => id in builtinRoles;

function fill(template: string, format: (value: Param) => string, params?: Record<string, Param>) {
  return template.replace(/\{(\w+)\}/g, (placeholder, name: string) => {
    const value = params?.[name];
    return value === undefined ? placeholder : format(value);
  });
}

export function translator(language: Language) {
  const catalog = catalogs[language];
  const number = new Intl.NumberFormat(language);
  const roles = catalog.roles as Record<string, { name: string; ability: string }>;
  const roleName = (id: string, fallback: string, imported: boolean) => (!imported && roles[id]?.name) || fallback;
  const roleAbility = (id: string, fallback: string, imported: boolean) => (!imported && roles[id]?.ability) || fallback;
  const team = (value: Team, plural = false) => (plural ? catalog.teamsPlural : catalog.teams)[value];
  const param = (value: Param): string => {
    if (typeof value === 'number') return number.format(value);
    if (typeof value === 'string') return value;
    if (Array.isArray(value)) return value.map(param).join(', ');
    if ('role' in value) return roleName(value.role, value.n, value.i);
    if ('ability' in value) return roleAbility(value.ability, value.n, value.i);
    if ('team' in value) return team(value.team);
    return message(value);
  };
  const message = (value: Msg): string => {
    if (typeof value === 'string') return value;
    if (Array.isArray(value)) return value.map(message).join('');
    const template = catalog.m[value.k as MsgKey];
    return template === undefined ? value.k : fill(template, param, value.v);
  };
  const plain = (template: string, params?: Params) => fill(template, (value) => param(value), params);
  return {
    language,
    t: (key: UiKey, params?: Params) => plain(catalog.ui[key], params),
    error: (code: string) => catalog.errors[code as ErrorKey] ?? catalog.errors.internal,
    caption: (key: CaptionKey) => catalog.ex[key],
    rule: (key: RuleKey) => catalog.rules[key],
    msg: message,
    roleName,
    roleAbility,
    team,
    number: (value: number) => number.format(value),
  };
}
export type Translator = ReturnType<typeof translator>;
