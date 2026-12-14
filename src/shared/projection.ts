// The one projection function (NFR-SEC-1): every viewer's state comes from here. The Storyteller sees
// everything; a player sees the public table plus their own character, prompt and inbox; spectators and
// TVs see only the public table.
import {
  bagPlayers, canVote, playersOf, canVoteOn, coreRoles, exileProblem, isEvil, isTraveller, recommended, roleOf, scriptFabled,
  scriptTravellers, seatList, shownRole, stepDef, suggestionNotes, tallyYes, threshold, exileThreshold, voteNeed,
} from './game';
import { CORE_TEAMS } from './roles';
import type { Game, PlayerState } from './state';
import type { AudienceView, HostView, PlayerView, PublicView } from './views';

export type Viewer = { role: 'host' } | { role: 'player'; pid: string } | { role: 'spectator' } | { role: 'tv' };

// Version stamp for wait_for_change and duplicate suppression: a hash of exactly what the viewer sees.
export function versionOf(value: unknown) {
  const text = JSON.stringify(value);
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return `${text.length.toString(36)}-${(hash >>> 0).toString(36)}`;
}

// The same stamp without who is online: polling agents wake only when the game itself changes.
export function quietVersion(view: HostView | PlayerView | AudienceView) {
  const { version: _version, ...rest } = view;
  if (rest.kind === 'host') return versionOf({ ...rest, online: [] });
  return versionOf({
    ...rest,
    storytellerOnline: false,
    seats: rest.seats.map((seat) => ({ ...seat, online: false })),
    waiting: rest.waiting.map((entry) => ({ ...entry, online: false })),
  });
}

function publicTable(game: Game, online: ReadonlySet<string>, storytellerOnline: boolean): Omit<PublicView, 'version'> {
  const seats = seatList(game);
  const vote = game.vote;
  const script = game.script;
  return {
    phase: game.phase,
    day: game.day,
    night: game.night,
    winner: game.winner,
    announce: game.announce,
    agentsAllowed: game.agentsAllowed,
    ghostVotes: game.ghostVotes,
    nomsOpen: game.nomsOpen,
    storytellerOnline,
    seats: seats.map((player, index) => ({
      pid: player.pid,
      name: player.name,
      kind: player.kind,
      seat: index + 1,
      alive: player.alive,
      ghostVote: player.ghostVote,
      canVote: canVote(game, player),
      traveller: isTraveller(game, player),
      travellerRole: isTraveller(game, player) && game.locked ? player.role : null,
      exiled: player.exiled,
      online: online.has(player.pid),
      left: player.left,
    })),
    waiting: playersOf(game, game.pending).map((player) => ({ pid: player.pid, name: player.name, kind: player.kind, online: online.has(player.pid) })),
    setup: recommended(game),
    threshold: threshold(game),
    exileThreshold: exileThreshold(game),
    nominations: game.nominations,
    vote: vote ? {
      kind: vote.kind,
      nominator: vote.nominator,
      nominee: vote.nominee,
      open: vote.open,
      hands: Object.entries(vote.votes).filter(([id, yes]) => yes && canVoteOn(game, game.players[id], vote)).length,
      need: voteNeed(game, vote),
      raised: vote.votes,
      eligible: seats.filter((player) => canVoteOn(game, player, vote)).map((player) => player.pid),
    } : null,
    block: game.block,
    exiledToday: game.exiledToday,
    script: {
      name: script?.name ?? 'Nightfall',
      author: script?.author ?? '',
      almanac: script?.almanac ?? '',
      builtin: !script,
      roles: coreRoles(game).filter((role) => (CORE_TEAMS as readonly string[]).includes(role.team)),
      travellers: scriptTravellers(game),
      fabled: scriptFabled(game).filter((role) => game.fabledOn.includes(role.id)),
      bootlegger: script?.bootlegger ?? [],
      jinxes: script?.jinxes ?? [],
    },
    // Characters are revealed to everyone only once the game is over.
    reveal: game.phase === 'over' ? seats.map((player) => ({
      pid: player.pid, name: player.name, role: player.role, evil: isEvil(game, player), thought: player.fakeRole,
    })) : null,
  };
}

function hostProjection(game: Game, online: ReadonlySet<string>): Omit<HostView, 'version'> {
  const { rng: _rng, ...visible } = game;
  const current = game.steps[game.stepIdx];
  return {
    kind: 'host',
    game: visible,
    online: [...game.seats, ...game.pending].filter((id) => online.has(id)),
    derived: {
      threshold: threshold(game),
      exileThreshold: exileThreshold(game),
      setup: recommended(game),
      bagPlayers: bagPlayers(game).length,
      voteYes: game.vote ? tallyYes(game, game.vote) : 0,
      voteNeed: voteNeed(game, game.vote),
      // Players who may still vote on the open vote and have not answered yet.
      voteWaiting: game.vote ? seatList(game).filter((player) => game.vote!.votes[player.pid] === undefined && canVoteOn(game, player, game.vote!)).map((player) => player.pid) : [],
      steps: game.steps.map((step) => {
        const definition = step.kind === 'role' ? stepDef(game, step) : null;
        return {
          key: step.key,
          choose: definition?.choose ?? 0,
          max: definition?.max ?? 0,
          usual: step.kind === 'role' ? stepDef(game, { ...step, chooseN: null }).max : 0,
          notes: step === current && step.kind === 'role' ? suggestionNotes(game, step) : [],
        };
      }),
      canStart: game.dealt && !game.locked,
    },
  };
}

function playerProjection(game: Game, player: PlayerState, table: Omit<PublicView, 'version'>): Omit<PlayerView, 'version'> {
  const id = player.pid;
  const seated = game.seats.includes(id);
  const shown = seated && game.locked ? shownRole(player) : null;
  const request = game.requests.find((entry) => entry.pid === id);
  const day = game.phase === 'day';
  const canNominate = seated && day && game.nomsOpen && player.alive && !player.nominated && !game.vote;
  return {
    ...table,
    kind: 'player',
    me: {
      pid: id,
      name: player.name,
      seated,
      left: player.left,
      alive: player.alive,
      ghostVote: player.ghostVote,
      canVote: seated && !!game.vote && canVoteOn(game, player, game.vote),
      myVote: game.vote?.votes[id] ?? null,
      traveller: seated && isTraveller(game, player),
      role: shown ? roleOf(game, shown) : null,
      evil: shown ? isEvil(game, player) : null,
      evilInfo: player.evilInfo,
      canNominate,
      canDuel: seated && day && player.alive && shown === 'duelist' && !player.duelUsed,
      // Only the players this seat could nominate right now; empty while it cannot nominate.
      nominatable: canNominate ? seatList(game).filter((target) => target.alive && !target.wasNominated).map((target) => target.pid) : [],
      exilable: day ? seatList(game).filter((target) => !exileProblem(game, target.pid)).map((target) => target.pid) : [],
      request: request ? { kind: request.kind, target: request.target } : null,
      prompt: player.prompt,
      msgs: player.msgs.slice(-40),
    },
  };
}

export function project(game: Game, viewer: Viewer, online: ReadonlySet<string> = new Set()): HostView | PlayerView | AudienceView {
  const storytellerOnline = online.has('host');
  if (viewer.role === 'host') {
    const view = hostProjection(game, online);
    return { ...view, version: versionOf(view) };
  }
  const table = publicTable(game, online, storytellerOnline);
  const player = viewer.role === 'player' ? game.players[viewer.pid] : undefined;
  if (player) {
    const view = playerProjection(game, player, table);
    return { ...view, version: versionOf(view) };
  }
  const view = { ...table, kind: 'audience' as const };
  return { ...view, version: versionOf(view) };
}
