import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { applyAction, createGame, isEvil, replay, roleOf, seatList, type Action } from '../../src/shared/game';
import type { HostCommand, PlayerCommand } from '../../src/shared/intents';
import { project, quietVersion } from '../../src/shared/projection';
import { BASE_ROLES } from '../../src/shared/roles';
import { parse } from '../../src/shared/script';
import type { Game } from '../../src/shared/state';
import { audienceView, hostView, playerView } from '../../src/shared/views';

let clock = 1_000;
const host = (command: HostCommand): Action => ({ ...command, by: 'host', at: clock++ } as Action);
const as = (pid: string, command: PlayerCommand): Action => ({ ...command, by: pid, at: clock++ } as Action);

function run(game: Game, action: Action) {
  const result = applyAction(game, action);
  if (result.error) throw new Error(`${action.type}: ${result.error}`);
  return result.game;
}
function attempt(game: Game, action: Action) {
  return applyAction(game, action).error;
}
function lobby(players: number, seed = 7) {
  let game = createGame(seed, true);
  for (let index = 1; index <= players; index++) game = run(game, { type: 'join', name: `P${index}`, kind: index === players ? 'agent' : 'human', at: clock++ });
  return game;
}
// A deterministic bag: Townsfolk / Outsiders / Minions / Demon chosen by id.
function dealt(players: number, ids: string[], seed = 7) {
  let game = lobby(players, seed);
  game = run(game, host({ type: 'set_selection', ids }));
  return run(game, host({ type: 'deal' }));
}
const byRole = (game: Game, role: string) => seatList(game).find((player) => player.role === role || player.fakeRole === role)!;
const step = (game: Game) => game.steps[game.stepIdx]!;
function finishNight(game: Game) {
  let current = game;
  while (step(current).kind !== 'dawn') {
    const now = step(current);
    if (now.kind === 'minion_info') current = run(current, host({ type: 'send_minion_info' }));
    else if (now.kind === 'demon_info') current = run(current, host({ type: 'send_demon_info' }));
    else current = run(current, host({ type: 'next_step' }));
  }
  return current;
}
const SEVEN = ['archivist', 'twin', 'censustaker', 'cartographer', 'oracle', 'hexer', 'shade'];

describe('lobby', () => {
  function execution(role: 'lucky' | 'debtor', mode: 'kill' | 'survive') {
    let game = dealt(5, [role, 'shade', 'hexer', 'oracle', 'twin']);
    game = run(run(game, host({ type: 'start_game' })), host({ type: 'start_day' }));
    game.block = { pid: byRole(game, role).pid, votes: 4 };
    return run(game, host({ type: 'end_day', mode }));
  }
  it('keeps Lucky One protection when execution was already nonlethal', () => {
    expect(byRole(execution('lucky', 'survive'), 'lucky')).toMatchObject({ alive: true, luckyUsed: false });
  });
  it('spends Lucky One protection on execution only once', () => {
    let game = execution('lucky', 'kill');
    expect(byRole(game, 'lucky')).toMatchObject({ alive: true, luckyUsed: true });
    game = run(game, host({ type: 'start_day' }));
    game.block = { pid: byRole(game, 'lucky').pid, votes: 4 };
    expect(byRole(run(game, host({ type: 'end_day', mode: 'kill' })), 'lucky').alive).toBe(false);
  });
  it('triggers Debtor on a surviving execution', () => {
    expect(execution('debtor', 'survive').debtorNight).toBe(true);
  });
  it('fills three distinct good bluffs even with a Sleepwalker at 15 seats', () => {
    const game = run(run(lobby(15, 4), host({ type: 'random_selection' })), host({ type: 'deal' }));
    expect(new Set(game.bluffs).size).toBe(3);
    for (const id of game.bluffs) {
      expect(['townsfolk', 'outsider']).toContain(roleOf(game, id).team);
      expect(game.selection).not.toContain(id);
      expect(id).not.toBe(byRole(game, 'sleepwalker').fakeRole);
    }
  });
  it('rejects a two-seat start', () => {
    expect(attempt(dealt(2, ['shade', 'twin']), host({ type: 'start_game' }))).toBe('bad_selection');
  });
  it('limits Travellers in the lobby and during play', () => {
    let game = lobby(10);
    for (const pid of game.seats.slice(5)) game = run(game, host({ type: 'toggle_traveller', pid }));
    expect.soft(attempt(game, host({ type: 'toggle_traveller', pid: 'p1' }))).toBe('seats_full');
    game = run(run(run(game, host({ type: 'random_selection' })), host({ type: 'deal' })), host({ type: 'start_game' }));
    game = run(game, { type: 'join', name: 'Late', kind: 'human', at: clock++ });
    expect(attempt(game, host({ type: 'seat_traveller', pid: 'p11', role: 'peddler', alignment: 'good', after: null }))).toBe('seats_full');
  });
  it.each([3, 4])('deals the adapted five-seat setup at %i', (count) => {
    const game = run(lobby(count), host({ type: 'random_selection' }));
    expect(game.selection).toHaveLength(count);
    expect(game.selection.map(id => roleOf(game, id).team)).toEqual([...Array(count - 2).fill('townsfolk'), 'minion', 'demon']);
    expect(run(run(game, host({ type: 'deal' })), host({ type: 'start_game' })).phase).toBe('night');
  });
  it('seats players, refuses bad selections and deals one character each', () => {
    let game = lobby(7);
    expect(game.seats).toEqual(['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7']);
    expect(attempt(game, host({ type: 'deal' }))).toBe('bad_selection');
    expect(attempt(game, host({ type: 'set_selection', ids: ['archivist', 'archivist'] }))).toBe('bad_selection');
    expect(attempt(game, host({ type: 'set_selection', ids: ['nobody'] }))).toBe('bad_selection');
    expect(attempt(game, host({ type: 'start_game' }))).toBe('not_dealt');
    game = run(game, host({ type: 'random_selection' }));
    expect(game.selection).toHaveLength(7);
    const counts = [0, 0, 0, 0];
    for (const id of game.selection) counts[['townsfolk', 'outsider', 'minion', 'demon'].indexOf(roleOf(game, id).team)]! += 1;
    expect(counts).toEqual([5, 0, 1, 1]);
    game = run(game, host({ type: 'deal' }));
    expect(game.dealt).toBe(true);
    expect(new Set(seatList(game).map((player) => player.role)).size).toBe(7);
    expect(game.bluffs).toHaveLength(3);
    // Changing who sits at the table undoes the deal.
    game = run(game, host({ type: 'seat_move', pid: 'p1', to: 3 }));
    expect(game.seats[3]).toBe('p1');
    game = run(game, host({ type: 'toggle_traveller', pid: 'p7' }));
    expect(game.dealt).toBe(false);
    game = run(game, host({ type: 'toggle_traveller', pid: 'p7' }));
    game = run(game, { type: 'leave', pid: 'p7', at: clock++ });
    expect(game.seats).not.toContain('p7');
    game = run(game, host({ type: 'kick', pid: 'p6' }));
    expect(game.players.p6).toBeUndefined();
    expect(attempt(game, host({ type: 'kick', pid: 'p6' }))).toBe('unknown_player');
    expect(attempt(game, host({ type: 'seat_move', pid: 'p9', to: 0 }))).toBe('unknown_player');
    expect(attempt(game, host({ type: 'toggle_traveller', pid: 'p9' }))).toBe('unknown_player');
    expect(attempt(game, { type: 'leave', pid: 'p9', at: clock++ })).toBe('unknown_player');
  });

  it('caps seats and players and refuses agents when they are off', () => {
    let game = lobby(20);
    expect(attempt(game, { type: 'join', name: 'Late', kind: 'human', at: clock++ })).toBe('room_full');
    game = run(game, host({ type: 'set_agents', allowed: false }));
    expect(attempt(game, { type: 'join', name: 'Bot', kind: 'agent', at: clock++ })).toBe('agents_disabled');
    game = run(game, host({ type: 'random_selection' }));
    expect(attempt(game, host({ type: 'deal' }))).toBe('too_many_bag');
    const big = run(game, host({ type: 'set_selection', ids: BASE_ROLES.map((role) => role.id).slice(0, 20) }));
    expect(attempt(big, host({ type: 'deal' }))).toBe('too_many_bag');
  });

  it('gives a Sleepwalker a false Townsfolk that is never a bluff', () => {
    const game = dealt(5, ['archivist', 'twin', 'sleepwalker', 'hexer', 'shade']);
    const sleeper = byRole(game, 'sleepwalker');
    expect(sleeper.role).toBe('sleepwalker');
    expect(sleeper.fakeRole).toBeTruthy();
    expect(roleOf(game, sleeper.fakeRole).team).toBe('townsfolk');
    expect(game.bluffs).not.toContain(sleeper.fakeRole);
    expect(game.selection).not.toContain(sleeper.fakeRole);
  });
});

describe('a full game', () => {
  it('runs nights, info, votes, executions and ends when the Demon dies', () => {
    let game = dealt(7, SEVEN);
    expect(attempt(game, host({ type: 'start_day' }))).toBe('not_night');
    game = run(game, host({ type: 'start_game' }));
    expect(game.phase).toBe('night');
    expect(game.locked).toBe(true);
    expect(attempt(game, host({ type: 'deal' }))).toBe('game_started');
    expect(step(game).kind).toBe('minion_info');
    const minion = byRole(game, 'hexer');
    const demon = byRole(game, 'shade');
    for (const player of seatList(game)) expect(player.msgs[0]?.text).toMatchObject({ k: 'youAre' });
    expect(attempt(game, host({ type: 'send_demon_info' }))).toBe('bad_step');
    game = run(game, host({ type: 'send_minion_info' }));
    expect(game.players[minion.pid]!.evilInfo?.demon).toEqual([demon.name]);
    expect(game.steps.find((s) => s.kind === 'minion_info')?.status).toBe('answered');
    game = run(game, host({ type: 'send_demon_info' }));
    expect(game.players[demon.pid]!.evilInfo?.minions).toEqual([minion.name]);
    expect(game.players[demon.pid]!.evilInfo?.bluffs).toHaveLength(3);
    // The Hexer is asked on their phone and answers there.
    expect(step(game).roleId).toBe('hexer');
    game = run(game, host({ type: 'prompt', key: step(game).key }));
    const prompt = game.players[minion.pid]!.prompt!;
    expect(prompt.min).toBe(1);
    expect(attempt(game, as(minion.pid, { type: 'answer', promptId: prompt.id + 1, targets: ['p1'] }))).toBe('no_prompt');
    expect(attempt(game, as(minion.pid, { type: 'answer', promptId: prompt.id, targets: ['p1', 'p2'] }))).toBe('bad_targets');
    const oracle = byRole(game, 'oracle');
    game = run(game, as(minion.pid, { type: 'answer', promptId: prompt.id, targets: [oracle.pid] }));
    // The Storyteller's log keeps the choice.
    expect(game.log.at(-1)?.text).toMatchObject({ k: 'choiceLog' });
    expect(game.players[oracle.pid]!.cursed).toBe(true);
    expect(game.players[minion.pid]!.prompt).toBeNull();
    // Information steps get a suggested true answer; the Storyteller sends text.
    game = run(game, host({ type: 'next_step' }));
    while (step(game).kind === 'role') {
      const current = step(game);
      if (current.roleId === 'oracle' || current.roleId === 'cartographer') {
        game = run(game, host({ type: 'host_choose', key: current.key, pid: demon.pid }));
        if (current.roleId === 'oracle') game = run(game, host({ type: 'host_choose', key: current.key, pid: minion.pid }));
      }
      const after = step(game);
      expect(after.sug).not.toBeNull();
      game = run(game, host({ type: 'send_info', key: after.key, text: 'Something true' }));
      game = run(game, host({ type: 'next_step' }));
    }
    expect(step(game).kind).toBe('dawn');
    expect(game.dawn?.deaths).toEqual([]);
    game = run(game, host({ type: 'start_day' }));
    expect(game.phase).toBe('day');
    expect(game.announce).toMatchObject({ k: 'dayNoDeath' });
    // Nominations: a request from a phone, accepted by the Storyteller.
    const [a, b] = seatList(game);
    expect(game.players[a!.pid]!.msgs.at(-1)?.text).toMatchObject({ k: 'dayNoDeath' });
    game = run(game, as(a!.pid, { type: 'nominate', target: b!.pid }));
    expect(game.players[a!.pid]!.msgs.at(-1)?.text).toMatchObject({ k: 'nomsNotOpen' });
    game = run(game, host({ type: 'toggle_noms' }));
    game = run(game, as(a!.pid, { type: 'nominate', target: demon.pid }));
    const other = seatList(game).find((player) => player.pid !== a!.pid && player.pid !== demon.pid)!;
    game = run(game, as(other.pid, { type: 'nominate', target: demon.pid }));
    const request = game.requests[0]!;
    game = run(game, host({ type: 'accept_request', id: request.id }));
    expect(game.vote?.nominee).toBe(demon.pid);
    // A second request to nominate the same player can no longer be accepted: it goes, and its asker hears.
    expect(game.requests.some((entry) => entry.target === demon.pid)).toBe(false);
    expect(game.players[other.pid]!.msgs.at(-1)?.text).toMatchObject({ k: 'requestSuperseded' });
    expect(attempt(game, host({ type: 'end_day', mode: 'kill' }))).toBe('vote_open');
    expect(hostView.parse(project(game, { role: 'host' })).derived.voteWaiting).toHaveLength(seatList(game).length);
    for (const player of seatList(game)) game = run(game, as(player.pid, { type: 'vote', yes: player.pid !== demon.pid }));
    expect(hostView.parse(project(game, { role: 'host' })).derived.voteWaiting).toEqual([]);
    game = run(game, host({ type: 'close_vote' }));
    expect(game.block).toEqual({ pid: demon.pid, votes: 6 });
    game = run(game, host({ type: 'end_day', mode: 'kill' }));
    expect(game.winner).toBe('good');
    expect(game.phase).toBe('over');
    expect(attempt(game, host({ type: 'next_step' }))).toBe('game_over');
    // A new game keeps the players.
    game = run(game, host({ type: 'new_game' }));
    expect(game.phase).toBe('lobby');
    expect(game.seats).toHaveLength(7);
    expect(seatList(game).every((player) => player.role === null && player.msgs.length === 0)).toBe(true);
  });

  it('lets the Demon kill at night and evil win with two players left', () => {
    let game = dealt(5, ['archivist', 'twin', 'censustaker', 'hexer', 'shade']);
    game = run(game, host({ type: 'start_game' }));
    expect(game.steps.some((entry) => entry.kind === 'minion_info')).toBe(false);
    game = finishNight(game);
    game = run(game, host({ type: 'start_day' }));
    const demon = byRole(game, 'shade');
    const victims = seatList(game).filter((player) => !isEvil(game, player));
    for (const victim of victims.slice(0, 2)) {
      game = run(game, host({ type: 'end_day', mode: 'none' }));
      expect(game.phase).toBe('night');
      while (step(game).roleId !== 'shade') game = run(game, host({ type: 'next_step' }));
      game = run(game, host({ type: 'prompt', key: step(game).key }));
      game = run(game, as(demon.pid, { type: 'answer', promptId: game.players[demon.pid]!.prompt!.id, targets: [victim.pid] }));
      game = finishNight(game);
      expect(game.dawn?.deaths).toEqual([victim.pid]);
      game = run(game, host({ type: 'start_day' }));
      expect(game.players[victim.pid]!.alive).toBe(false);
    }
    expect(game.phase).toBe('day');
    // Three alive: the third death ends it.
    game = run(game, host({ type: 'set_alive', pid: victims[2]!.pid, alive: false }));
    expect(game.winner).toBe('evil');
    const reveal = project(game, { role: 'tv' });
    expect(reveal.kind === 'audience' && reveal.reveal?.length).toBe(5);
  });

  it('applies protection, the Sentinel, the Lucky One and a cursed Demon at dawn', () => {
    let game = dealt(6, ['herbalist', 'sentinel', 'lucky', 'archivist', 'hexer', 'hollow']);
    game = run(game, host({ type: 'start_game' }));
    game = finishNight(game);
    game = run(game, host({ type: 'start_day' }));
    const night = (choose: (current: Game) => Game) => {
      let current = run(game, host({ type: 'end_day', mode: 'none' }));
      current = choose(current);
      return finishNight(current);
    };
    const pick = (current: Game, role: string, targets: string[]) => {
      let next = current;
      const key = next.steps.find((entry) => entry.roleId === role)!.key;
      for (const target of targets) next = run(next, host({ type: 'host_choose', key, pid: target }));
      return next;
    };
    const herbalist = byRole(game, 'herbalist');
    const sentinel = byRole(game, 'sentinel');
    const lucky = byRole(game, 'lucky');
    const archivist = byRole(game, 'archivist');
    // Herbalist protection is applied when its step is passed.
    let tonight = night((current) => {
      let next = pick(current, 'herbalist', [archivist.pid]);
      while (step(next).roleId !== 'herbalist') next = run(next, host({ type: 'next_step' }));
      next = run(next, host({ type: 'next_step' }));
      return pick(next, 'hollow', [archivist.pid, lucky.pid]);
    });
    expect(tonight.dawn?.deaths).toEqual([]);
    expect(tonight.dawn?.used).toEqual([{ pid: lucky.pid, flag: 'luckyUsed' }]);
    tonight = run(tonight, host({ type: 'start_day' }));
    expect(tonight.players[lucky.pid]!.luckyUsed).toBe(true);
    expect(tonight.players[archivist.pid]!.alive).toBe(true);
    // The Sentinel stops every death that night.
    tonight = night((current) => pick(current, 'hollow', [sentinel.pid]));
    expect(tonight.dawn?.sentinel).toBe(true);
    expect(tonight.dawn?.deaths).toEqual([]);
    // The Storyteller can add a death by hand.
    tonight = run(tonight, host({ type: 'toggle_death', pid: herbalist.pid }));
    expect(tonight.dawn?.deaths).toEqual([herbalist.pid]);
    tonight = run(tonight, host({ type: 'toggle_death', pid: herbalist.pid }));
    expect(tonight.dawn?.deaths).toEqual([]);
    // A cursed Demon kills nobody.
    const demon = byRole(game, 'hollow');
    tonight = night((current) => pick(run(current, host({ type: 'set_flag', pid: demon.pid, flag: 'cursed', value: true })), 'hollow', [herbalist.pid]));
    expect(tonight.dawn?.deaths).toEqual([]);
    expect(tonight.dawn?.notes[0]).toMatchObject({ k: 'dawnDemonCursed' });
  });

  it('handles the Hothead, the Witness, the Heir, the Debtor and the Duelist', () => {
    let game = dealt(9, ['hothead', 'witness', 'debtor', 'duelist', 'magistrate', 'archivist', 'twin', 'heir', 'shade']);
    game = run(game, host({ type: 'start_game' }));
    game = finishNight(game);
    game = run(game, host({ type: 'start_day' }));
    game = run(game, host({ type: 'toggle_noms' }));
    const hothead = byRole(game, 'hothead');
    const witness = byRole(game, 'witness');
    const debtor = byRole(game, 'debtor');
    const duelist = byRole(game, 'duelist');
    const magistrate = byRole(game, 'magistrate');
    const heir = byRole(game, 'heir');
    const demon = byRole(game, 'shade');
    // The Hothead nominating a good player dies at once.
    game = run(game, host({ type: 'open_vote', nominator: hothead.pid, nominee: witness.pid }));
    expect(game.players[hothead.pid]!.alive).toBe(false);
    expect(attempt(game, host({ type: 'open_vote', nominator: witness.pid, nominee: debtor.pid }))).toBe('refused');
    // The Magistrate's vote counts twice; the dead Hothead spends a ghost vote.
    game = run(game, host({ type: 'host_vote', pid: magistrate.pid, yes: true }));
    game = run(game, as(hothead.pid, { type: 'vote', yes: true }));
    game = run(game, as(debtor.pid, { type: 'vote', yes: true }));
    const view = project(game, { role: 'host' });
    expect(view.kind === 'host' && view.derived.voteYes).toBe(4);
    game = run(game, host({ type: 'close_vote' }));
    expect(game.block).toEqual({ pid: witness.pid, votes: 4 });
    expect(game.players[hothead.pid]!.ghostVote).toBe(false);
    expect(attempt(game, as(hothead.pid, { type: 'nominate', target: debtor.pid }))).toBeUndefined();
    expect(game.players[hothead.pid]!.msgs.length).toBeGreaterThan(0);
    // A tie clears the block.
    game = run(game, host({ type: 'open_vote', nominator: debtor.pid, nominee: magistrate.pid }));
    for (const voter of [witness, duelist, debtor, heir]) game = run(game, as(voter.pid, { type: 'vote', yes: true }));
    game = run(game, host({ type: 'close_vote' }));
    expect(game.block).toBeNull();
    // A duel request is resolved by the Storyteller.
    game = run(game, as(duelist.pid, { type: 'duel', target: heir.pid }));
    expect(attempt(game, as(duelist.pid, { type: 'duel', target: duelist.pid }))).toBe('bad_targets');
    expect(attempt(game, as(heir.pid, { type: 'duel', target: debtor.pid }))).toBe('refused');
    game = run(game, host({ type: 'resolve_duel', id: game.requests.at(-1)!.id, kill: true }));
    expect(game.players[heir.pid]!.alive).toBe(false);
    // A dead player cannot be nominated.
    expect(attempt(game, host({ type: 'open_vote', nominator: duelist.pid, nominee: heir.pid }))).toBe('refused');
    expect(attempt(game, as(duelist.pid, { type: 'duel', target: debtor.pid }))).toBe('refused');
    expect(attempt(game, host({ type: 'resolve_duel', id: 999, kill: false }))).toBe('no_request');
    // The Witness learns an evil player when they die.
    game = run(game, host({ type: 'set_alive', pid: witness.pid, alive: false }));
    expect(game.players[witness.pid]!.msgs.at(-1)?.text).toMatchObject({ k: 'witness' });
    game = run(game, host({ type: 'set_alive', pid: witness.pid, alive: true }));
    expect(game.players[witness.pid]!.alive).toBe(true);
    // An executed Debtor lets the Demon kill twice.
    game = run(game, host({ type: 'open_vote', nominator: duelist.pid, nominee: debtor.pid }));
    for (const voter of seatList(game)) if (voter.alive) game = run(game, as(voter.pid, { type: 'vote', yes: true }));
    game = run(game, host({ type: 'close_vote' }));
    game = run(game, host({ type: 'end_day', mode: 'kill' }));
    expect(game.debtorNight).toBe(true);
    const kill = game.steps.find((entry) => entry.roleId === 'shade')!;
    const definition = project(game, { role: 'host' });
    expect(definition.kind === 'host' && definition.derived.steps.find((entry) => entry.key === kill.key)?.max).toBe(2);
    // The Heir dead, nobody inherits; the Demon dying ends the game.
    game = run(game, host({ type: 'set_alive', pid: demon.pid, alive: false }));
    expect(game.winner).toBe('good');
  });

  it('makes the Heir the Demon when the Demon dies with 5 or more alive', () => {
    let game = dealt(6, ['archivist', 'twin', 'censustaker', 'lucky', 'heir', 'shade']);
    game = run(game, host({ type: 'start_game' }));
    const heir = byRole(game, 'heir');
    game = run(game, host({ type: 'set_alive', pid: byRole(game, 'shade').pid, alive: false }));
    expect(game.winner).toBeNull();
    expect(game.players[heir.pid]!.role).toBe('shade');
    expect(game.players[heir.pid]!.msgs.at(-1)?.text).toMatchObject({ k: 'heirMsg' });
  });

  it('ends with no winner at the 30-day cap and when the Storyteller says so', () => {
    let game = dealt(5, ['archivist', 'twin', 'censustaker', 'hexer', 'shade']);
    game = run(game, host({ type: 'start_game' }));
    for (let day = 1; day <= 30; day++) {
      game = run(game, host({ type: 'force_day' }));
      game = run(game, host({ type: 'force_night' }));
    }
    expect(game.day).toBe(30);
    game = run(game, host({ type: 'force_day' }));
    expect(game.winner).toBe('none');
    let other = dealt(5, ['archivist', 'twin', 'censustaker', 'hexer', 'shade']);
    expect(attempt(other, host({ type: 'declare_winner', side: 'evil' }))).toBe('not_started');
    other = run(other, host({ type: 'start_game' }));
    other = run(other, host({ type: 'declare_winner', side: 'evil' }));
    expect(other.announce).toMatchObject({ k: 'evilWins' });
  });
});

describe('Travellers and exile', () => {
  it('announces Travellers, seats late joiners and exiles by half of all players', () => {
    let game = lobby(7);
    game = run(game, host({ type: 'toggle_traveller', pid: 'p7' }));
    game = run(game, host({ type: 'set_selection', ids: ['archivist', 'twin', 'censustaker', 'cartographer', 'hexer', 'shade'] }));
    game = run(game, host({ type: 'deal' }));
    expect(game.players.p7!.role).toBe('wanderer');
    game = run(game, host({ type: 'set_player', pid: 'p7', alignment: 'evil' }));
    game = run(game, host({ type: 'start_game' }));
    // 6 in the bag: no Minion info night.
    expect(game.steps.some((entry) => entry.kind === 'minion_info')).toBe(false);
    expect(game.players.p1!.msgs[0]?.text).toMatchObject({ k: 'travellerPublic' });
    expect(game.players.p7!.evilInfo?.demon).toHaveLength(1);
    // A late joiner waits until the Storyteller seats them.
    game = run(game, { type: 'join', name: 'Late', kind: 'human', at: clock++ });
    expect(game.pending).toEqual(['p8']);
    expect(attempt(game, as('p8', { type: 'nominate', target: 'p1' }))).toBe('not_started');
    expect(attempt(game, host({ type: 'seat_traveller', pid: 'p8', role: 'shade', alignment: 'good', after: null }))).toBe('bad_role');
    game = run(game, host({ type: 'seat_traveller', pid: 'p8', role: 'peddler', alignment: 'good', after: 'p2' }));
    expect(game.seats.indexOf('p8')).toBe(2);
    expect(attempt(game, host({ type: 'seat_traveller', pid: 'p8', role: 'peddler', alignment: 'good', after: null }))).toBe('not_pending');
    game = finishNight(game);
    game = run(game, host({ type: 'start_day' }));
    expect(attempt(game, host({ type: 'open_exile', caller: null, target: 'p1' }))).toBe('refused');
    game = run(game, as('p1', { type: 'exile', target: 'p7' }));
    game = run(game, host({ type: 'accept_request', id: game.requests[0]!.id }));
    expect(game.vote?.kind).toBe('exile');
    for (const voter of ['p1', 'p2', 'p3', 'p4']) game = run(game, as(voter, { type: 'vote', yes: true }));
    game = run(game, host({ type: 'close_vote' }));
    expect(game.players.p7!.alive).toBe(false);
    expect(game.players.p7!.exiled).toBe(true);
    expect(game.executedToday).toBeNull();
    // The same Traveller cannot be called again today; a failed call is still the day's one.
    game = run(game, as('p2', { type: 'exile', target: 'p8' }));
    game = run(game, host({ type: 'accept_request', id: game.requests[0]!.id }));
    game = run(game, host({ type: 'close_vote' }));
    expect(game.players.p8!.alive).toBe(true);
    game = run(game, as('p3', { type: 'exile', target: 'p8' }));
    expect(game.players.p3!.msgs.at(-1)?.text).toMatchObject([{ k: 'exileRefused' }, { k: 'alreadyExileCalled' }]);
  });

  it('lets players cancel requests and the Storyteller decline or cancel', () => {
    let game = dealt(5, ['archivist', 'twin', 'censustaker', 'hexer', 'shade']);
    game = run(game, host({ type: 'start_game' }));
    game = run(game, host({ type: 'force_day' }));
    game = run(game, host({ type: 'toggle_noms' }));
    game = run(game, as('p1', { type: 'nominate', target: 'p2' }));
    game = run(game, as('p1', { type: 'cancel_request' }));
    expect(game.requests).toEqual([]);
    game = run(game, as('p1', { type: 'nominate', target: 'p2' }));
    game = run(game, host({ type: 'drop_request', id: game.requests[0]!.id }));
    expect(game.players.p1!.msgs.at(-1)?.text).toMatchObject({ k: 'requestDeclined' });
    game = run(game, host({ type: 'open_vote', nominator: 'p1', nominee: 'p2' }));
    game = run(game, host({ type: 'cancel_vote' }));
    expect(game.players.p1!.nominated).toBe(false);
    expect(attempt(game, host({ type: 'close_vote' }))).toBe('no_vote');
    game = run(game, host({ type: 'toggle_noms' }));
    expect(game.nomsOpen).toBe(false);
  });
});

describe('Storyteller tools', () => {
  it('changes characters, flags, reminders, messages and Fabled', () => {
    let game = dealt(5, ['archivist', 'twin', 'censustaker', 'hexer', 'shade']);
    game = run(game, host({ type: 'start_game' }));
    game = run(game, host({ type: 'set_player', pid: 'p1', role: 'sleepwalker' }));
    expect(game.players.p1!.fakeRole).toBeTruthy();
    game = run(game, host({ type: 'set_player', pid: 'p1', role: 'twin' }));
    expect(game.players.p1!.fakeRole).toBeNull();
    expect(attempt(game, host({ type: 'set_player', pid: 'p1', role: 'nobody' }))).toBe('bad_role');
    game = run(game, host({ type: 'set_flag', pid: 'p2', flag: 'poisoned', value: true }));
    game = run(game, host({ type: 'set_reminders', pid: 'p2', reminders: ['Poisoned', 'Poisoned'] }));
    expect(game.players.p2!.reminders).toEqual(['Poisoned']);
    game = run(game, host({ type: 'private_message', pid: 'p3', text: 'Hello' }));
    game = run(game, host({ type: 'broadcast', text: 'Everyone' }));
    expect(game.players.p3!.msgs.slice(-2).map((entry) => entry.text)).toEqual(['Hello', '📣 Everyone']);
    game = run(game, host({ type: 'set_ghost_votes', on: false }));
    expect(game.ghostVotes).toBe(false);
    expect(attempt(game, host({ type: 'toggle_fabled', id: 'djinn' }))).toBe('bad_role');
    expect(attempt(game, host({ type: 'goto_step', index: 99 }))).toBe('bad_step');
    game = run(game, host({ type: 'goto_step', index: 0 }));
    game = run(game, host({ type: 'prev_step' }));
    expect(attempt(game, host({ type: 'set_choose', key: 'nope', n: 1 }))).toBe('bad_step');
  });

  it('imports a script and keeps it bounded', () => {
    const script = parse([{ id: '_meta', name: 'Custom' }, { id: 'alpha', name: 'Alpha', team: 'townsfolk', ability: 'Each night, choose a player: learn something.' },
      { id: 'beta', name: 'Beta', team: 'townsfolk', ability: 'You do nothing.' }, { id: 'gamma', name: 'Gamma', team: 'outsider', ability: 'You do nothing.' },
      { id: 'delta', name: 'Delta', team: 'minion', ability: 'You do nothing.' }, { id: 'omega', name: 'Omega', team: 'demon', ability: 'Each night*, choose a player: they die.' },
      { id: 'fab', name: 'Fab', team: 'fabled', ability: 'Fabulous.' }]);
    let game = lobby(5);
    game = run(game, host({ type: 'set_script', script }));
    expect(attempt(game, host({ type: 'set_selection', ids: ['archivist'] }))).toBe('bad_selection');
    game = run(game, host({ type: 'set_selection', ids: ['alpha', 'beta', 'gamma', 'delta', 'omega'] }));
    game = run(game, host({ type: 'deal' }));
    game = run(game, host({ type: 'toggle_fabled', id: 'fab' }));
    game = run(game, host({ type: 'start_game' }));
    game = run(game, host({ type: 'toggle_fabled', id: 'fab' }));
    game = run(game, host({ type: 'toggle_fabled', id: 'fab' }));
    expect(game.players.p1!.msgs.at(-1)?.text).toMatchObject({ k: 'fabledAdded' });
    const view = project(game, { role: 'spectator' });
    expect(view.kind === 'audience' && view.script.name).toBe('Custom');
    expect(view.kind === 'audience' && view.script.fabled.map((role) => role.id)).toEqual(['fab']);
    game = run(game, host({ type: 'declare_winner', side: 'good' }));
    game = run(game, host({ type: 'new_game' }));
    game = run(game, host({ type: 'set_script', script: null }));
    expect(game.script).toBeNull();
  });
});

describe('determinism', () => {
  function scripted(seed: number) {
    clock = 50_000;
    const actions: Action[] = [];
    let game = createGame(seed, true);
    const push = (action: Action) => { actions.push(action); game = run(game, action); };
    for (let index = 1; index <= 8; index++) push({ type: 'join', name: `Seat ${index}`, kind: 'human', at: clock++ });
    push(host({ type: 'random_selection' }));
    push(host({ type: 'deal' }));
    push(host({ type: 'start_game' }));
    while (step(game).kind !== 'dawn') {
      const now = step(game);
      if (now.kind === 'minion_info') push(host({ type: 'send_minion_info' }));
      else if (now.kind === 'demon_info') push(host({ type: 'send_demon_info' }));
      else {
        const others = game.seats.filter((id) => id !== now.pid);
        const max = project(game, { role: 'host' });
        const count = max.kind === 'host' ? max.derived.steps[game.stepIdx]!.choose : 0;
        for (const id of others.slice(0, count)) push(host({ type: 'host_choose', key: now.key, pid: id }));
        push(host({ type: 'next_step' }));
      }
    }
    push(host({ type: 'start_day' }));
    push(host({ type: 'end_day', mode: 'none' }));
    return { game, actions };
  }

  it('replays the same seed and actions to identical state', () => {
    for (const seed of [1, 2, 3]) {
      const { game, actions } = scripted(seed);
      expect(JSON.stringify(replay(seed, true, actions))).toBe(JSON.stringify(game));
    }
  });

  it('keeps the fingerprint of three seeded games', () => {
    const hash = createHash('sha256');
    for (const seed of [11, 22, 33]) hash.update(JSON.stringify(scripted(seed).game));
    expect(hash.digest('hex')).toMatchSnapshot();
  });
});

describe('projection', () => {
  it('shows each viewer only what the rules allow', () => {
    let game = dealt(8, ['archivist', 'twin', 'censustaker', 'sleepwalker', 'oracle', 'hexer', 'whisperer', 'shade']);
    game = run(game, host({ type: 'toggle_traveller', pid: 'p8' }));
    game = run(game, host({ type: 'set_selection', ids: ['archivist', 'twin', 'censustaker', 'sleepwalker', 'oracle', 'hexer', 'shade'] }));
    game = run(game, host({ type: 'deal' }));
    game = run(game, host({ type: 'start_game' }));
    game = run(game, host({ type: 'private_message', pid: 'p1', text: 'secret-for-p1' }));
    game = run(game, { type: 'join', name: 'Watcher', kind: 'human', at: clock++ });
    const online = new Set(['host', 'p1']);
    const hostSide = hostView.parse(project(game, { role: 'host' }, online));
    expect(hostSide.game.players.p1!.role).toBeTruthy();
    expect(hostSide.derived.steps.length).toBe(game.steps.length);
    const audience = audienceView.parse(project(game, { role: 'tv' }, online));
    expect(audience.storytellerOnline).toBe(true);
    expect(audience.seats.find((seat) => seat.pid === 'p1')?.online).toBe(true);
    expect(audience.seats.find((seat) => seat.pid === 'p8')?.travellerRole).toBe('wanderer');
    expect(audience.seats.filter((seat) => seat.travellerRole).length).toBe(1);
    expect(audience.waiting.map((entry) => entry.name)).toEqual(['Watcher']);
    expect(audience.reveal).toBeNull();
    // The agents' version ignores who is online, but not the game.
    for (const viewer of [{ role: 'host' }, { role: 'tv' }, { role: 'player', pid: 'p1' }] as const) {
      expect(quietVersion(project(game, viewer, online))).toBe(quietVersion(project(game, viewer, new Set())));
      expect(project(game, viewer, online).version).not.toBe(project(game, viewer, new Set()).version);
    }
    expect(quietVersion(project(game, { role: 'tv' }))).not.toBe(quietVersion(project(run(game, host({ type: 'set_alive', pid: 'p2', alive: false })), { role: 'tv' })));
    const text = JSON.stringify(audience);
    for (const hidden of ['secret-for-p1', 'evilInfo', 'fakeRole', 'bluffs', 'selection', 'reminders', '"msgs"', 'prompt']) expect(text).not.toContain(hidden);
    for (const player of seatList(game)) {
      const view = playerView.parse(project(game, { role: 'player', pid: player.pid }));
      const own = JSON.stringify(view);
      expect(view.me.role?.id).toBe(player.fakeRole ?? player.role);
      if (player.role === 'sleepwalker') expect(view.me.role?.id).not.toBe('sleepwalker');
      for (const other of seatList(game)) if (other.pid !== player.pid && other.msgs.length) {
        for (const message of other.msgs) if (typeof message.text === 'string') expect(own).not.toContain(message.text);
      }
      expect(own).not.toContain('"bluffs":["');
    }
    const late = playerView.parse(project(game, { role: 'player', pid: 'p9' }));
    expect(late.me.seated).toBe(false);
    expect(late.me.role).toBeNull();
    // Unknown players and spectators get the public table.
    expect(project(game, { role: 'player', pid: 'p99' }).kind).toBe('audience');
    expect(project(game, { role: 'spectator' }).kind).toBe('audience');
  });

  it('shows votes, requests and the block publicly but hand weights only to the Storyteller', () => {
    let game = dealt(5, ['duelist', 'magistrate', 'censustaker', 'hexer', 'shade']);
    game = run(game, host({ type: 'start_game' }));
    game = run(game, host({ type: 'force_day' }));
    expect(playerView.parse(project(game, { role: 'player', pid: byRole(game, 'duelist').pid })).me.canDuel).toBe(true);
    game = run(game, host({ type: 'toggle_noms' }));
    game = run(game, as('p1', { type: 'nominate', target: 'p2' }));
    let mine = playerView.parse(project(game, { role: 'player', pid: 'p1' }));
    expect(mine.me.request).toEqual({ kind: 'nominate', target: 'p2' });
    expect(mine.me.canNominate).toBe(true);
    const other = playerView.parse(project(game, { role: 'player', pid: 'p2' }));
    expect(other.me.request).toBeNull();
    game = run(game, host({ type: 'accept_request', id: game.requests[0]!.id }));
    const magistrate = byRole(game, 'magistrate');
    game = run(game, as(magistrate.pid, { type: 'vote', yes: true }));
    mine = playerView.parse(project(game, { role: 'player', pid: magistrate.pid }));
    expect(mine.vote?.hands).toBe(1);
    expect(mine.me.myVote).toBe(true);
    expect(mine.me.canVote).toBe(true);
    const host2 = hostView.parse(project(game, { role: 'host' }));
    expect(host2.derived.voteYes).toBe(2);
    game = run(game, host({ type: 'close_vote' }));
    const audience = audienceView.parse(project(game, { role: 'spectator' }));
    expect(audience.nominations).toHaveLength(1);
    const duelist = playerView.parse(project(game, { role: 'player', pid: byRole(game, 'censustaker').pid }));
    expect(duelist.me.canDuel).toBe(false);
    expect(duelist.me.exilable).toEqual([]);
  });
});

describe('performance (NFR-PERF-2)', () => {
  it('applies a Storyteller action and projects every viewer of a 20-seat game within 100 ms', () => {
    let game = lobby(20);
    const seats = seatList(game).map((player) => player.pid);
    for (const pid of seats.slice(15)) game = run(game, host({ type: 'toggle_traveller', pid }));
    game = run(game, host({ type: 'random_selection' }));
    game = run(game, host({ type: 'deal' }));
    game = run(game, host({ type: 'start_game' }));
    const started = performance.now();
    const next = run(game, host({ type: 'broadcast', text: 'Timing check' }));
    project(next, { role: 'host' });
    project(next, { role: 'spectator' });
    for (const pid of seats) project(next, { role: 'player', pid });
    expect(performance.now() - started).toBeLessThan(100);
  });
});

describe('night prompts', () => {
  it('keep every projection valid while a player has a prompt (found in the 2026-12-12 playtest)', () => {
    let game = dealt(4, ['cartographer', 'witness', 'whisperer', 'shade']);
    game = run(game, host({ type: 'start_game' }));
    game = run(game, host({ type: 'prompt', key: step(game).key }));
    const pid = step(game).pid!;
    expect(game.players[pid]!.prompt).toBeTruthy();
    expect(hostView.safeParse(project(game, { role: 'host' })).success).toBe(true);
    expect(playerView.safeParse(project(game, { role: 'player', pid })).success).toBe(true);
    for (const other of seatList(game)) if (other.pid !== pid) expect(project(game, { role: 'player', pid: other.pid })).toMatchObject({ me: { prompt: null } });
  });
});
