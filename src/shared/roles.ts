// Nightfall's own character set (original). Names and abilities live in the i18n catalogs under
// `roles.<id>`; this file holds the mechanics. `first` / `other`: when the character wakes.
// `order` = position in the night, `choose` = players to pick, `upTo` = optional extra picks,
// `effect` = what the engine applies (kill | protect | curse), `info` = suggested-answer helper.
import type { Role, SetupCounts } from './schema';

const builtin = (role: Omit<Role, 'image' | 'imported' | 'name' | 'ability'>): Role => ({ ...role, name: role.id, ability: '', image: [], imported: false });

export const BASE_ROLES: Role[] = [
  builtin({ id: 'archivist', team: 'townsfolk', icon: '📜', first: { order: 40, info: 'archivist' } }),
  builtin({ id: 'twin', team: 'townsfolk', icon: '🪞', first: { order: 41, info: 'twin' } }),
  builtin({ id: 'censustaker', team: 'townsfolk', icon: '🧮', first: { order: 42, info: 'census' } }),
  builtin({ id: 'cartographer', team: 'townsfolk', icon: '🗺️', first: { order: 43, choose: 1, info: 'cartographer' }, other: { order: 60, choose: 1, info: 'cartographer' } }),
  builtin({ id: 'oracle', team: 'townsfolk', icon: '🔮', first: { order: 44, choose: 2, info: 'oracle' }, other: { order: 61, choose: 2, info: 'oracle' } }),
  builtin({ id: 'herbalist', team: 'townsfolk', icon: '🌿', other: { order: 20, choose: 1, notSelf: true, effect: 'protect' } }),
  builtin({ id: 'tracker', team: 'townsfolk', icon: '👣', other: { order: 62, choose: 1, info: 'tracker' } }),
  builtin({ id: 'gravedigger', team: 'townsfolk', icon: '⚰️', other: { order: 63, info: 'gravedigger' } }),
  builtin({ id: 'witness', team: 'townsfolk', icon: '👁️' }),
  builtin({ id: 'sentinel', team: 'townsfolk', icon: '🛡️' }),
  builtin({ id: 'duelist', team: 'townsfolk', icon: '⚔️' }),
  builtin({ id: 'magistrate', team: 'townsfolk', icon: '⚖️' }),
  builtin({ id: 'sleepwalker', team: 'outsider', icon: '💤' }),
  builtin({ id: 'hothead', team: 'outsider', icon: '🔥' }),
  builtin({ id: 'lucky', team: 'outsider', icon: '🍀' }),
  builtin({ id: 'debtor', team: 'outsider', icon: '🪙' }),
  builtin({ id: 'hexer', team: 'minion', icon: '🕸️', first: { order: 10, choose: 1, effect: 'curse' }, other: { order: 10, choose: 1, effect: 'curse' } }),
  builtin({ id: 'whisperer', team: 'minion', icon: '🗝️', first: { order: 30, choose: 1, info: 'whisperer' }, other: { order: 40, choose: 1, info: 'whisperer' } }),
  builtin({ id: 'mimic', team: 'minion', icon: '🎭' }),
  builtin({ id: 'heir', team: 'minion', icon: '👑' }),
  builtin({ id: 'shade', team: 'demon', icon: '🌑', other: { order: 30, choose: 1, effect: 'kill' } }),
  builtin({ id: 'hollow', team: 'demon', icon: '🕳️', other: { order: 30, choose: 1, upTo: 2, effect: 'kill' } }),
];

// Built-in Travellers (original). They join any game and are never dealt from the bag.
export const BASE_TRAVELLERS: Role[] = [
  builtin({ id: 'wanderer', team: 'traveller', icon: '🧭', other: { order: 70, choose: 1 } }),
  builtin({ id: 'peddler', team: 'traveller', icon: '🎒', other: { order: 21, choose: 1, notSelf: true, effect: 'protect' } }),
];

export const BUILTIN_IDS = new Set([...BASE_ROLES, ...BASE_TRAVELLERS].map((role) => role.id));

export const TEAM_ICON: Record<Role['team'], string> = {
  townsfolk: '🏠', outsider: '🌀', minion: '🗡️', demon: '😈', traveller: '🧳', fabled: '📖', loric: '🜁',
};

export const CORE_TEAMS = ['townsfolk', 'outsider', 'minion', 'demon'] as const;
export const isEvilTeam = (team: string) => team === 'minion' || team === 'demon';

// Setup counts by player count: [townsfolk, outsiders, minions, demons].
const SETUP: Record<number, SetupCounts> = {
  5: [3, 0, 1, 1], 6: [3, 1, 1, 1], 7: [5, 0, 1, 1], 8: [5, 1, 1, 1], 9: [5, 2, 1, 1],
  10: [7, 0, 2, 1], 11: [7, 1, 2, 1], 12: [7, 2, 2, 1], 13: [9, 0, 3, 1], 14: [9, 1, 3, 1], 15: [9, 2, 3, 1],
};
export const setupFor = (players: number): SetupCounts =>
  players === 3 || players === 4 ? [players - 2, 0, 1, 1] : SETUP[Math.min(15, Math.max(5, players))] ?? [3, 0, 1, 1];
