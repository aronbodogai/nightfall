// The Storyteller's device: lobby and seating, characters and script, the night order, the day's votes,
// the grimoire and the log. Every button sends an intent; the server decides (NFR-SEC-2).
import QRCode from 'qrcode';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { UiKey } from '../shared/i18n';
import { BASE_ROLES, BASE_TRAVELLERS, CORE_TEAMS, isEvilTeam } from '../shared/roles';
import type { Role } from '../shared/schema';
import type { PlayerState } from '../shared/state';
import type { HostView } from '../shared/views';
import { exportReplay } from './api';
import type { Input } from './connection';
import { ImportSheet } from './import';
import { Dialog, MsgText, Pill, RoleArt, RoleButton, Tabs, Time, TownCircle, roleName, useT } from './ui';

type Tab = 'town' | 'setup' | 'night' | 'day' | 'log' | 'more';
type Send = (input: Input) => boolean;
const FLAGS = ['drunk', 'poisoned', 'cursed', 'protected', 'ghostVote'] as const;
const FLAG_LABEL: Record<(typeof FLAGS)[number], UiKey> = { drunk: 'flagDrunk', poisoned: 'flagPoisoned', cursed: 'flagCursed', protected: 'flagProtected', ghostVote: 'flagGhostVote' };

interface Context { view: HostView; send: Send; roles: Role[]; role: (id: string | null) => Role | null; seats: PlayerState[]; name: (pid: string | null | undefined) => string }

export function HostScreen({ view, send, pairing, code, token, leave, openRules }: {
  view: HostView; send: Send; pairing: string; code: string; token: string; leave: (forget: boolean) => void; openRules: () => void;
}) {
  const game = view.game;
  const [tab, setTab] = useState<Tab>(game.phase === 'night' || game.phase === 'day' ? game.phase : 'town');
  useEffect(() => {
    if (game.phase === 'night' || game.phase === 'day') setTab(game.phase);
    // The game is over: the winner, a new game and the replay are on More.
    if (game.phase === 'over') setTab('more');
  }, [game.phase, game.day, game.night]);
  const roles = useMemo(() => game.script
    ? [...game.script.roles, ...game.script.travellers, ...game.script.fabled]
    : [...BASE_ROLES, ...BASE_TRAVELLERS], [game.script]);
  const context: Context = {
    view, send, roles,
    role: (id) => (id ? roles.find((entry) => entry.id === id) ?? [...BASE_ROLES, ...BASE_TRAVELLERS].find((entry) => entry.id === id) ?? null : null),
    seats: game.seats.map((id) => game.players[id]).filter((player): player is PlayerState => !!player),
    name: (pid) => (pid ? game.players[pid]?.name ?? '?' : '—'),
  };
  const requests = game.requests.length;
  return <>
    <main className="wrap">
      {game.announce && <div className="banner small" role="status"><MsgText msg={game.announce} /></div>}
      {tab === 'town' && <Town context={context} code={code} />}
      {tab === 'setup' && <Setup context={context} />}
      {tab === 'night' && <Night context={context} />}
      {tab === 'day' && <Day context={context} />}
      {tab === 'log' && <Log context={context} />}
      {tab === 'more' && <More context={context} pairing={pairing} code={code} token={token} leave={leave} openRules={openRules} />}
    </main>
    <Tabs<Tab> active={tab} onChange={setTab} tabs={[
      { id: 'town', icon: '🏘', label: game.locked ? 'grimoire' : 'players' },
      { id: 'setup', icon: '🎭', label: 'characters' },
      { id: 'night', icon: '🌙', label: 'night' },
      { id: 'day', icon: '☀', label: 'day', badge: requests },
      { id: 'log', icon: '📜', label: 'log' },
      { id: 'more', icon: '⋯', label: 'more' },
    ]} />
  </>;
}

function JoinCard({ code }: { code: string }) {
  const t = useT();
  const lan = (window as { __LAN__?: string[] }).__LAN__ ?? [];
  const urls = (lan.length ? lan : [location.origin]).map((origin) => `${origin}/?room=${code}`);
  const [svg, setSvg] = useState('');
  useEffect(() => { void QRCode.toString(urls[0]!, { type: 'svg', margin: 2, errorCorrectionLevel: 'M' }).then(setSvg); }, [urls[0]]);
  return <div className="card center stack">
    <div className="code" aria-label={t.t('roomCode')}>{code}</div>
    {svg && <div className="qr" role="img" aria-label={t.t('scanToJoin')} dangerouslySetInnerHTML={{ __html: svg }} />}
    <p className="small muted">{t.t('scanToJoin')}</p>
    {urls.map((url) => <p key={url} className="small"><code>{url}</code></p>)}
  </div>;
}

function Town({ context, code }: { context: Context; code: string }) {
  const t = useT();
  const { view, send, seats, role } = context;
  const game = view.game;
  const [open, setOpen] = useState<string | null>(null);
  const [seating, setSeating] = useState<string | null>(null);
  const online = new Set(view.online);
  const waiting = game.pending.map((id) => game.players[id]).filter((player): player is PlayerState => !!player);
  return <section className="stack">
    {!game.locked && <JoinCard code={code} />}
    {/* Agents are refused while this is off; the setting also lives on More. */}
    {!game.locked && <label className="check"><input type="checkbox" checked={game.agentsAllowed} onChange={(event) => send({ type: 'set_agents', allowed: event.currentTarget.checked })} /> {t.t('allowAgents')}</label>}
    {game.locked && <TownCircle seats={seats.map((player) => ({
      pid: player.pid, name: player.name, alive: player.alive,
      label: role(player.role) ? roleName(t, role(player.role)) : undefined,
      tone: player.alignment === 'evil' || (!player.alignment && isEvilTeam(role(player.role)?.team ?? '')) ? 'evil' : 'good',
    }))} onPick={setOpen} />}
    <h2>{t.t('seatsCount', { n: seats.length })}</h2>
    <div className="list card">
      {seats.map((player, index) => {
        const character = role(player.role);
        const traveller = game.travellerPids.includes(player.pid);
        return <div key={player.pid} className={`item ${player.alive ? '' : 'dead'}`}>
          <span className="seat">{index + 1}</span>
          <button type="button" className="main ghost left" onClick={() => setOpen(player.pid)} disabled={!game.locked && !traveller}>
            <span className="name">{player.name}{player.kind === 'agent' ? ' 🤖' : ''}</span>
            <span className={`small ${online.has(player.pid) ? 'alive-label' : 'muted'}`}> · {t.t(online.has(player.pid) ? 'online' : 'offline')}</span>
            <div className="small row">
              {traveller && <Pill>🧳 {t.t('traveller')}</Pill>}
              {character && <Pill tone={isEvilTeam(character.team) || player.alignment === 'evil' ? 'evil' : 'good'}>{roleName(t, character)}</Pill>}
              {player.fakeRole && <Pill tone="warn">{t.t('thinks', { role: roleName(t, role(player.fakeRole)) })}</Pill>}
              {player.alignment && <Pill tone={player.alignment}>{t.t(player.alignment)}</Pill>}
              {FLAGS.filter((flag) => flag !== 'ghostVote' && player[flag]).map((flag) => <Pill key={flag} tone="warn">{t.t(FLAG_LABEL[flag])}</Pill>)}
              {!player.alive && <Pill tone="dead">{player.ghostVote && game.ghostVotes ? t.t('deadGhost') : t.t('deadNoVote')}</Pill>}
              {player.reminders.map((reminder) => <Pill key={reminder}>🔖 {reminder}</Pill>)}
              {player.left && <Pill tone="warn">{t.t('leftGame')}</Pill>}
            </div>
          </button>
          {!game.locked && <div className="row">
            <button type="button" className="sm" aria-label={t.t('moveUp')} disabled={index === 0} onClick={() => send({ type: 'seat_move', pid: player.pid, to: index - 1 })}>↑</button>
            <button type="button" className="sm" aria-label={t.t('moveDown')} disabled={index === seats.length - 1} onClick={() => send({ type: 'seat_move', pid: player.pid, to: index + 1 })}>↓</button>
            <button type="button" className={`sm ${traveller ? 'primary' : ''}`} aria-pressed={traveller} aria-label={t.t('markTraveller')} onClick={() => send({ type: 'toggle_traveller', pid: player.pid })}>🧳</button>
            <button type="button" className="sm danger" aria-label={t.t('kick')} onClick={() => { if (confirm(t.t('kickConfirm', { name: player.name }))) send({ type: 'kick', pid: player.pid }); }}>✕</button>
          </div>}
        </div>;
      })}
      {seats.length === 0 && <p className="muted item">{t.t('noPlayersYet')}</p>}
    </div>
    {waiting.length > 0 && <>
      <h2>{t.t('waitingPlayers')}</h2>
      <div className="list card">{waiting.map((player) => <div key={player.pid} className="item">
        <span className="main">{player.name}{player.kind === 'agent' ? ' 🤖' : ''}</span>
        <button type="button" className="sm primary" onClick={() => setSeating(player.pid)}>{t.t('seatTraveller')}</button>
        <button type="button" className="sm danger" aria-label={t.t('kick')} onClick={() => send({ type: 'kick', pid: player.pid })}>✕</button>
      </div>)}</div>
    </>}
    {open && game.players[open] && <PlayerSheet context={context} player={game.players[open]} close={() => setOpen(null)} />}
    {seating && game.players[seating] && <SeatTravellerSheet context={context} player={game.players[seating]} close={() => setSeating(null)} />}
  </section>;
}

function RoleSelect({ context, value, onChange, teams, label, allowNone = false }: {
  context: Context; value: string | null; onChange: (id: string | null) => void; teams?: readonly string[]; label: string; allowNone?: boolean;
}) {
  const t = useT();
  const options = context.roles.filter((entry) => !teams || teams.includes(entry.team));
  return <label className="field">{label}
    <select value={value ?? ''} onChange={(event) => onChange(event.currentTarget.value || null)}>
      {allowNone && <option value="">—</option>}
      {options.map((entry) => <option key={entry.id} value={entry.id}>{roleName(t, entry)} ({t.team(entry.team)})</option>)}
    </select>
  </label>;
}

function PlayerSheet({ context, player, close }: { context: Context; player: PlayerState; close: () => void }) {
  const t = useT();
  const { send, view, role } = context;
  const game = view.game;
  const [message, setMessage] = useState('');
  const [reminder, setReminder] = useState('');
  const reminderOptions = [...new Set(context.roles.flatMap((entry) => [...(entry.reminders ?? []), ...(entry.remindersGlobal ?? [])]))];
  return <Dialog title={player.name} close={close}>
    <div className="stack">
      {role(player.role) && <RoleButton role={role(player.role)!} jinxes={game.script?.jinxes ?? []} />}
      <RoleSelect context={context} label={t.t('character')} value={player.role} allowNone={!game.locked} onChange={(id) => id && send({ type: 'set_player', pid: player.pid, role: id })} />
      <RoleSelect context={context} label={t.t('thinksTheyAre')} value={player.fakeRole} allowNone teams={['townsfolk', 'outsider', 'minion', 'demon']} onChange={(id) => send({ type: 'set_player', pid: player.pid, fakeRole: id })} />
      <label className="field">{t.t('alignment')}
        <select value={player.alignment ?? ''} onChange={(event) => send({ type: 'set_player', pid: player.pid, alignment: (event.currentTarget.value || null) as 'good' | 'evil' | null })}>
          <option value="">{t.t('byCharacter')}</option><option value="good">{t.t('good')}</option><option value="evil">{t.t('evil')}</option>
        </select>
      </label>
      {game.locked && <div className="grid2">
        {FLAGS.map((flag) => <button key={flag} type="button" className={player[flag] ? 'primary' : ''} aria-pressed={player[flag]}
          onClick={() => send({ type: 'set_flag', pid: player.pid, flag, value: !player[flag] })}>{t.t(FLAG_LABEL[flag])}: {t.t(player[flag] ? 'yes' : 'no')}</button>)}
        <button type="button" className={player.alive ? 'danger' : 'okb'} onClick={() => send({ type: 'set_alive', pid: player.pid, alive: !player.alive })}>{t.t(player.alive ? 'kill' : 'revive')}</button>
      </div>}
      <h3>{t.t('reminders')}</h3>
      <div className="row">{player.reminders.map((entry) => <button key={entry} type="button" className="sm" onClick={() => send({ type: 'set_reminders', pid: player.pid, reminders: player.reminders.filter((x) => x !== entry) })}>🔖 {entry} ✕</button>)}</div>
      <div className="row">
        <input className="grow" list="reminder-options" aria-label={t.t('addReminder')} value={reminder} maxLength={60} onChange={(event) => setReminder(event.currentTarget.value)} />
        <datalist id="reminder-options">{reminderOptions.map((entry) => <option key={entry} value={entry} />)}</datalist>
        <button type="button" className="sm" disabled={!reminder.trim()} onClick={() => { send({ type: 'set_reminders', pid: player.pid, reminders: [...player.reminders, reminder.trim()].slice(-20) }); setReminder(''); }}>{t.t('add')}</button>
      </div>
      <h3>{t.t('privateMessage')}</h3>
      <textarea aria-label={t.t('privateMessage')} value={message} maxLength={2000} onChange={(event) => setMessage(event.currentTarget.value)} />
      <button type="button" className="primary block" disabled={!message.trim()} onClick={() => { send({ type: 'private_message', pid: player.pid, text: message.trim() }); setMessage(''); }}>{t.t('send')}</button>
      <h3>{t.t('inboxOf', { name: player.name })}</h3>
      {player.msgs.slice(-8).reverse().map((entry, index) => <div key={index} className="msg small"><Time ts={entry.ts} /><MsgText msg={entry.text} /></div>)}
    </div>
  </Dialog>;
}

function SeatTravellerSheet({ context, player, close }: { context: Context; player: PlayerState; close: () => void }) {
  const t = useT();
  const travellers = context.roles.filter((entry) => entry.team === 'traveller');
  const [choice, setChoice] = useState(travellers[0]?.id ?? '');
  const [alignment, setAlignment] = useState<'good' | 'evil'>('good');
  const [after, setAfter] = useState(context.seats.at(-1)?.pid ?? '');
  return <Dialog title={t.t('seatTravellerTitle', { name: player.name })} close={close}>
    <div className="stack">
      <label className="field">{t.t('character')}<select value={choice} onChange={(event) => setChoice(event.currentTarget.value)}>
        {travellers.map((entry) => <option key={entry.id} value={entry.id}>{roleName(t, entry)}</option>)}</select></label>
      <label className="field">{t.t('alignment')}<select value={alignment} onChange={(event) => setAlignment(event.currentTarget.value as 'good' | 'evil')}>
        <option value="good">{t.t('good')}</option><option value="evil">{t.t('evil')}</option></select></label>
      <label className="field">{t.t('sitsAfter')}<select value={after} onChange={(event) => setAfter(event.currentTarget.value)}>
        {context.seats.map((seat) => <option key={seat.pid} value={seat.pid}>{seat.name}</option>)}</select></label>
      <button type="button" className="primary block" disabled={!choice} onClick={() => { context.send({ type: 'seat_traveller', pid: player.pid, role: choice, alignment, after: after || null }); close(); }}>{t.t('seatTraveller')}</button>
    </div>
  </Dialog>;
}

function Setup({ context }: { context: Context }) {
  const t = useT();
  const { view, send, roles } = context;
  const game = view.game;
  const [importing, setImporting] = useState(false);
  const counts = CORE_TEAMS.map((team) => game.selection.filter((id) => context.role(id)?.team === team).length);
  const fabled = roles.filter((entry) => entry.team === 'fabled' || entry.team === 'loric');
  const toggle = (id: string) => send({ type: 'set_selection', ids: game.selection.includes(id) ? game.selection.filter((x) => x !== id) : [...game.selection, id] });
  return <section className="stack">
    <div className="card stack">
      <div className="row"><div className="grow">
        <b>{game.script ? game.script.name : t.t('builtinSet')}</b>
        {game.script?.author && <span className="small muted"> · {t.t('byAuthor', { author: game.script.author })}</span>}
        {game.script && game.script.missing.length > 0 && <p className="small warn">{t.t('unknownIds', { ids: game.script.missing.join(', ') })}</p>}
      </div>
        {!game.locked && <button type="button" className="sm" onClick={() => setImporting(true)}>{t.t('importScript')}</button>}</div>
    </div>
    {!game.locked && <>
      <div className="card stack">
        <p>{t.t('bagPlayers', { n: view.derived.bagPlayers })}</p>
        <div className="grid4">{CORE_TEAMS.map((team, index) => <div key={team} className={`count ${counts[index] === view.derived.setup[index] ? 'ok' : ''}`}>
          <b>{counts[index]} / {view.derived.setup[index]}</b><span className="small">{t.team(team, true)}</span></div>)}</div>
        <div className="grid3">
          <button type="button" onClick={() => send({ type: 'random_selection' })}>{t.t('randomPick')}</button>
          <button type="button" className="primary" disabled={game.selection.length !== view.derived.bagPlayers} onClick={() => send({ type: 'deal' })}>{t.t('deal')}</button>
          <button type="button" className="primary" disabled={!view.derived.canStart} onClick={() => send({ type: 'start_game' })}>{t.t('startGame')}</button>
        </div>
        {game.dealt && <p className="small ok-text">{t.t('dealtHint')}</p>}
      </div>
      {CORE_TEAMS.map((team) => <div key={team} className="card">
        <h3>{t.team(team, true)}</h3>
        <div className="chips">{roles.filter((entry) => entry.team === team).map((entry) => <button key={entry.id} type="button" className={`chip-button ${game.selection.includes(entry.id) ? 'on' : ''}`}
          aria-pressed={game.selection.includes(entry.id)} onClick={() => toggle(entry.id)}><RoleArt role={entry} size="sm" /> {roleName(t, entry)}</button>)}</div>
      </div>)}
    </>}
    {game.dealt && game.bluffs.length > 0 && <div className="card"><h3>{t.t('bluffs')}</h3><div className="role-list">{game.bluffs.map((id) => context.role(id) && <RoleButton key={id} role={context.role(id)!} />)}</div></div>}
    {fabled.length > 0 && <div className="card">
      <h3>{t.t('fabled')}</h3>
      <div className="chips">{fabled.map((entry) => <button key={entry.id} type="button" className={`chip-button ${game.fabledOn.includes(entry.id) ? 'on' : ''}`} aria-pressed={game.fabledOn.includes(entry.id)}
        onClick={() => send({ type: 'toggle_fabled', id: entry.id })}><RoleArt role={entry} size="sm" /> {roleName(t, entry)}</button>)}</div>
    </div>}
    <div className="card"><h3>{t.t('scriptCharacters')}</h3>
      <div className="role-list">{roles.map((entry) => <RoleButton key={entry.id} role={entry} jinxes={game.script?.jinxes ?? []} />)}</div></div>
    {importing && <ImportSheet current={game.script} use={(script) => send({ type: 'set_script', script })} close={() => setImporting(false)} />}
  </section>;
}

function Night({ context }: { context: Context }) {
  const t = useT();
  const { view, send, name, role, seats } = context;
  const game = view.game;
  // Bring the step being run into view: Next sits at the bottom, the new step's controls at the top.
  useEffect(() => {
    document.querySelector('.steps .step.current')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, [game.night, game.stepIdx]);
  if (game.phase !== 'night') return <p className="muted">{t.t('notNight')}</p>;
  const current = game.steps[game.stepIdx];
  // Players a Demon chose tonight: their later steps usually do not happen, so they are marked.
  const demonChose = new Set(game.steps.filter((step) => step.kind === 'role' && role(step.roleId ?? null)?.team === 'demon').flatMap((step) => step.choice));
  return <section className="stack">
    <h2>🌙 {t.t('nightN', { n: game.night })}</h2>
    <ol className="steps">{game.steps.map((step, index) => {
      const info = view.derived.steps[index];
      const label = step.kind === 'minion_info' ? t.t('minionInfo') : step.kind === 'demon_info' ? t.t('demonInfo') : step.kind === 'dawn' ? t.t('dawn')
        : `${roleName(t, role(step.roleId ?? null))} · ${name(step.pid)}`;
      return <li key={step.key} className={`step ${index === game.stepIdx ? 'current' : index < game.stepIdx ? 'done' : ''}`}>
        <button type="button" className="ghost block left" aria-current={index === game.stepIdx ? 'step' : undefined} onClick={() => send({ type: 'goto_step', index })}>
          {label}{step.kind === 'role' && role(step.roleId ?? null)?.team !== 'demon' && demonChose.has(step.pid ?? '') ? ' 🗡' : ''}{step.status === 'answered' ? ' ✓' : step.status === 'prompted' ? ' ⏳' : ''}{step.sent ? ' ✉' : ''}
        </button>
        {index === game.stepIdx && current && <CurrentStep context={context} index={index} demonChose={demonChose.has(step.pid ?? '') && role(step.roleId ?? null)?.team !== 'demon'} notes={info?.notes ?? []} max={info?.max ?? 0} choose={info?.choose ?? 0} usual={info?.usual ?? 0} />}
      </li>;
    })}</ol>
    <div className="grid2">
      <button type="button" disabled={game.stepIdx === 0} onClick={() => send({ type: 'prev_step' })}>← {t.t('back')}</button>
      {current?.kind === 'dawn'
        // Separate elements, so a second tap on Next never lands on Start the day.
        ? <button key="start-day" type="button" className="primary" onClick={() => send({ type: 'start_day' })}>☀ {t.t('startDay')}</button>
        : <button key="next-step" type="button" className="primary" onClick={() => send({ type: 'next_step' })}>{t.t('next')} →</button>}
    </div>
    <p className="small muted">{t.t('aliveCount', { alive: seats.filter((player) => player.alive).length, total: seats.length })}</p>
  </section>;
}

function CurrentStep({ context, index, demonChose, notes, max, choose, usual }: { context: Context; index: number; demonChose: boolean; notes: HostView['derived']['steps'][number]['notes']; max: number; choose: number; usual: number }) {
  const t = useT();
  const { view, send, name, role, seats } = context;
  const game = view.game;
  const step = game.steps[index]!;
  const [text, setText] = useState('');
  const suggestion = step.sug ? t.msg(step.sug) : '';
  useEffect(() => setText(step.sent || suggestion), [step.key, step.sent, suggestion]);
  if (step.kind === 'minion_info' || step.kind === 'demon_info') {
    const minions = seats.filter((player) => role(player.role)?.team === 'minion').map((player) => player.name);
    const demons = seats.filter((player) => role(player.role)?.team === 'demon').map((player) => player.name);
    return <div className="stack">
      <p className="small">{t.t('demonIs', { names: demons.join(', ') || '—' })} · {t.t('minionsAre', { names: minions.join(', ') || '—' })}</p>
      {step.kind === 'demon_info' && <p className="small">{t.t('bluffs')}: {game.bluffs.map((id) => roleName(t, role(id))).join(', ')}</p>}
      <button type="button" className="primary block" onClick={() => send({ type: step.kind === 'minion_info' ? 'send_minion_info' : 'send_demon_info' })}>{t.t('sendAndNext')}</button>
    </div>;
  }
  if (step.kind === 'dawn') {
    return <div className="stack">
      {game.dawn?.notes.map((note, position) => <p key={position} className="small"><MsgText msg={note} /></p>)}
      <p>{t.t('deathsTonight')}</p>
      <div className="chips">{seats.filter((player) => player.alive).map((player) => <button key={player.pid} type="button" className={`chip-button ${game.dawn?.deaths.includes(player.pid) ? 'on danger' : ''}`}
        aria-pressed={game.dawn?.deaths.includes(player.pid) ?? false} onClick={() => send({ type: 'toggle_death', pid: player.pid })}>💀 {player.name}</button>)}</div>
    </div>;
  }
  const character = role(step.roleId ?? null);
  const player = game.players[step.pid ?? ''];
  return <div className="stack">
    {character && <RoleButton role={character}>{player && <span className="small muted"> · {player.name}</span>}</RoleButton>}
    {demonChose && <p className="small warn">🗡 {t.t('demonChoseTonight', { name: player?.name ?? '?' })}</p>}
    {notes.map((note, position) => <p key={position} className="small warn"><MsgText msg={note} /></p>)}
    {max > 0 && <>
      <div className="row">
        {/* Asking again replaces the player's prompt, so once they were asked it is a quieter button. */}
        <button type="button" className={step.status === 'pending' ? 'primary' : ''} onClick={() => send({ type: 'prompt', key: step.key })}>
          📱 {step.status === 'pending' ? t.t('askPlayer') : t.t('askAgain')}</button>
        <label className="field inline">{t.t('picks')}
          <select aria-label={t.t('picks')} value={step.chooseN ?? choose} onChange={(event) => send({ type: 'set_choose', key: step.key, n: Number(event.currentTarget.value) })}>
            {[0, 1, 2, 3].map((value) => <option key={value} value={value}>{value}</option>)}
          </select></label>
      </div>
      {max !== usual &&<p className="small warn">{t.t('picksChanged', { n: usual })}</p>}
      <p className="small muted">{t.t('orChooseFor', { name: player?.name ?? '?' })} {step.choice.length ? `· ${t.t('chose', { names: step.choice.map(name).join(', ') })}` : ''}</p>
      <TownCircle seats={seats.map((seat) => ({ pid: seat.pid, name: seat.name, alive: seat.alive }))} selected={step.choice} onPick={(pid) => send({ type: 'host_choose', key: step.key, pid })} />
    </>}
    {max === 0 && step.chooseN === null && <button type="button" className="sm" onClick={() => send({ type: 'set_choose', key: step.key, n: 1 })}>{t.t('letChoose')}</button>}
    {suggestion && <p className="small">{t.t('trueAnswer', { text: suggestion })}</p>}
    <label className="field">{t.t('infoToSend')}
      <textarea value={text} maxLength={2000} onChange={(event) => setText(event.currentTarget.value)} placeholder={t.t('infoFor', { name: player?.name ?? '?' })} /></label>
    {/* Sent text stays in the box; the button only wakes again once the text is changed. */}
    {step.sent && text.trim() === step.sent
      ? <button type="button" className="block" disabled>✓ {t.t('infoSent')}</button>
      : <button type="button" className="block" disabled={!text.trim()} onClick={() => send({ type: 'send_info', key: step.key, text: text.trim() })}>✉ {t.t('sendInfo')}</button>}
    {suggestion && !step.sent && <p className="small warn">{t.t('infoNotSent')}</p>}
  </div>;
}

// A new request can appear where the Storyteller is about to tap (a player replaced theirs). Its buttons wake
// after a moment, so a tap meant for the old row never accepts the new one.
function RequestRow({ children }: { children: ReactNode }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => { const timer = setTimeout(() => setArmed(true), 800); return () => clearTimeout(timer); }, []);
  return <fieldset className="row request" disabled={!armed}>{children}</fieldset>;
}

function Day({ context }: { context: Context }) {
  const t = useT();
  const { view, send, name, seats } = context;
  const game = view.game;
  const [nominator, setNominator] = useState('');
  const [nominee, setNominee] = useState('');
  const [ending, setEnding] = useState(false);
  if (game.phase !== 'day') return <p className="muted">{t.t('notDay')}</p>;
  const vote = game.vote;
  const travellers = seats.filter((player) => game.travellerPids.includes(player.pid) && player.alive);
  return <section className="stack">
    <div className="row"><h2 className="grow">☀ {t.t('dayN', { n: game.day })}</h2>
      <button type="button" className={game.nomsOpen ? 'okb' : 'primary'} disabled={!!vote} onClick={() => send({ type: 'toggle_noms' })}>{t.t(game.nomsOpen ? 'closeNoms' : 'openNoms')}</button></div>
    {game.requests.length > 0 && <div className="card stack">
      <h3>{t.t('requests')}</h3>
      {game.requests.map((request) => <RequestRow key={request.id}>
        <span className="grow">{t.t(request.kind === 'nominate' ? 'reqNominate' : request.kind === 'exile' ? 'reqExile' : 'reqDuel', { a: name(request.pid), b: name(request.target) })}</span>
        {request.kind === 'duel' ? <>
          <span className="small muted">{t.t('realRoles', { a: roleName(t, context.role(game.players[request.pid]?.role ?? null)), b: roleName(t, context.role(game.players[request.target]?.role ?? null)) })}</span>
          <button type="button" className="sm danger" onClick={() => send({ type: 'resolve_duel', id: request.id, kill: true })}>{t.t('dies')}</button>
          <button type="button" className="sm" onClick={() => send({ type: 'resolve_duel', id: request.id, kill: false })}>{t.t('nothing')}</button>
        </> : <button type="button" className="sm primary" disabled={!!vote} onClick={() => send({ type: 'accept_request', id: request.id })}>{t.t('accept')}</button>}
        <button type="button" className="sm" onClick={() => send({ type: 'drop_request', id: request.id })}>{t.t('decline')}</button>
      </RequestRow>)}
    </div>}
    {vote ? <div className="card stack">
      <h3>{vote.kind === 'exile' ? t.t('exileOf', { name: name(vote.nominee) }) : t.t('voteOn', { a: name(vote.nominator), b: name(vote.nominee) })}</h3>
      <div className="votebig">{view.derived.voteYes} / {view.derived.voteNeed}</div>
      <p className="small muted">{view.derived.voteWaiting.length ? t.t('notVotedYet', { names: view.derived.voteWaiting.map(name).join(', ') }) : t.t('allVoted')}</p>
      <div className="hands">{seats.map((player) => {
        // Three states: hand up, hand down (they answered), and not answered yet, so the Storyteller knows whom to wait for.
        const answer = vote.votes[player.pid];
        const raised = answer === true;
        return <button key={player.pid} type="button" className={`hand ${raised ? 'yes' : 'no'} ${answer === undefined ? 'novote' : ''}`} aria-pressed={raised} onClick={() => send({ type: 'host_vote', pid: player.pid, yes: !raised })}>
          <span>{player.alive ? '' : '💀 '}{player.name}</span><b>{raised ? '✋' : answer === false ? t.t('no') : '…'}</b></button>;
      })}</div>
      <div className="grid2">
        <button type="button" onClick={() => send({ type: 'cancel_vote' })}>{t.t('cancelVote')}</button>
        <button type="button" className="primary" onClick={() => send({ type: 'close_vote' })}>{t.t('countVote')}</button>
      </div>
    </div> : <div className="card stack">
      <h3>{t.t('openVoteTitle')}</h3>
      <div className="grid2">
        <label className="field">{t.t('nominator')}<select value={nominator} onChange={(event) => setNominator(event.currentTarget.value)}>
          <option value="">—</option>{seats.filter((player) => player.alive && !player.nominated).map((player) => <option key={player.pid} value={player.pid}>{player.name}</option>)}</select></label>
        <label className="field">{t.t('nominee')}<select value={nominee} onChange={(event) => setNominee(event.currentTarget.value)}>
          <option value="">—</option>{seats.filter((player) => player.alive && !player.wasNominated).map((player) => <option key={player.pid} value={player.pid}>{player.name}</option>)}</select></label>
      </div>
      <button type="button" className="primary block" disabled={!nominator || !nominee} onClick={() => { send({ type: 'open_vote', nominator, nominee }); setNominator(''); setNominee(''); }}>{t.t('openVote')}</button>
      {travellers.length > 0 && <div className="row">{travellers.filter((player) => !game.exiledToday.includes(player.pid)).map((player) =>
        <button key={player.pid} type="button" className="sm" onClick={() => send({ type: 'open_exile', caller: null, target: player.pid })}>{t.t('exileOf', { name: player.name })}</button>)}</div>}
    </div>}
    {game.nominations.length > 0 && <div className="card stack">
      <h3>{t.t('todaysVotes')}</h3>
      {game.nominations.map((entry, index) => <p key={index} className="small">{name(entry.nominator)} → <b>{name(entry.nominee)}</b>: {entry.votes} / {view.derived.threshold} {entry.voters.length ? `(✋ ${entry.voters.join(', ')})` : ''}</p>)}
      {game.block && <p>⚖ {t.t('onBlock', { name: name(game.block.pid), n: game.block.votes })}</p>}
    </div>}
    <button type="button" className="danger block" disabled={!!vote} onClick={() => setEnding(true)}>{t.t('endDay')}</button>
    {ending && <Dialog title={t.t('endDayN', { n: game.day })} close={() => setEnding(false)}>
      <div className="stack">
        {game.block ? <>
          <p>{t.t('mostVotes', { name: name(game.block.pid), n: game.block.votes })} · {roleName(t, context.role(game.players[game.block.pid]?.role ?? null))}</p>
          <p className="small muted">{t.t('checkAbilities')}</p>
          <button type="button" className="danger block" onClick={() => { send({ type: 'end_day', mode: 'kill' }); setEnding(false); }}>💀 {t.t('executeDies', { name: name(game.block.pid) })}</button>
          <div className="grid2">
            <button type="button" onClick={() => { send({ type: 'end_day', mode: 'survive' }); setEnding(false); }}>{t.t('executedSurvives')}</button>
            <button type="button" onClick={() => { send({ type: 'end_day', mode: 'none' }); setEnding(false); }}>{t.t('noExecution')}</button>
          </div>
        </> : <>
          <p>{t.t('nobodyOnBlock')}</p>
          <button type="button" className="primary block" onClick={() => { send({ type: 'end_day', mode: 'none' }); setEnding(false); }}>{t.t('endWithoutExecution')}</button>
        </>}
      </div>
    </Dialog>}
  </section>;
}

function Log({ context }: { context: Context }) {
  const t = useT();
  const [text, setText] = useState('');
  return <section className="stack">
    <div className="card stack">
      <label className="field">{t.t('broadcast')}<textarea value={text} maxLength={2000} onChange={(event) => setText(event.currentTarget.value)} /></label>
      <button type="button" className="primary block" disabled={!text.trim()} onClick={() => { context.send({ type: 'broadcast', text: text.trim() }); setText(''); }}>📣 {t.t('sendToAll')}</button>
    </div>
    <div className="card">{[...context.view.game.log].reverse().map((entry, index) => <div key={index} className="logline small">
      <span className="pill">{entry.phase}</span> <MsgText msg={entry.text} /></div>)}</div>
  </section>;
}

function More({ context, pairing, code, token, leave, openRules }: { context: Context; pairing: string; code: string; token: string; leave: (forget: boolean) => void; openRules: () => void }) {
  const t = useT();
  const { view, send } = context;
  const game = view.game;
  async function download() {
    const reply = await exportReplay(code, token);
    if (!reply.ok) return alert(t.error(reply.code));
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([JSON.stringify(reply.data, null, 2)], { type: 'application/json' }));
    link.download = `nightfall-${code}.json`;
    link.click();
  }
  return <section className="stack">
    <div className="card stack">
      <h3>{t.t('tvBoard')}</h3>
      <button type="button" onClick={() => send({ type: 'pair_tv' })}>{t.t('getPairingCode')}</button>
      {pairing && <p>{t.t('pairingShown', { url: `${location.origin}/tv`, code })} <b className="code">{pairing}</b></p>}
    </div>
    <div className="card stack">
      <label className="check"><input type="checkbox" checked={game.agentsAllowed} onChange={(event) => send({ type: 'set_agents', allowed: event.currentTarget.checked })} /> {t.t('allowAgents')}</label>
      <label className="check"><input type="checkbox" checked={game.ghostVotes} onChange={(event) => send({ type: 'set_ghost_votes', on: event.currentTarget.checked })} /> {t.t('ghostVotesRule')}</label>
    </div>
    {game.locked && game.phase !== 'over' && <div className="card stack">
      <h3>{t.t('phase')}</h3>
      <div className="grid2">
        <button type="button" onClick={() => send({ type: 'force_night' })}>🌙 {t.t('jumpNight')}</button>
        <button type="button" onClick={() => send({ type: 'force_day' })}>☀ {t.t('jumpDay')}</button>
      </div>
      <h3>{t.t('declareWinner')}</h3>
      <div className="grid2">
        <button type="button" className="good" onClick={() => { if (confirm(t.t('confirmWinner'))) send({ type: 'declare_winner', side: 'good' }); }}>{t.t('goodWins')}</button>
        <button type="button" className="danger" onClick={() => { if (confirm(t.t('confirmWinner'))) send({ type: 'declare_winner', side: 'evil' }); }}>{t.t('evilWins')}</button>
      </div>
    </div>}
    {game.phase === 'over' && <div className="card stack">
      <button type="button" className="primary" onClick={() => send({ type: 'new_game' })}>{t.t('newGame')}</button>
      <button type="button" onClick={() => void download()}>{t.t('exportReplay')}</button>
    </div>}
    <div className="card stack">
      <button type="button" onClick={openRules}>{t.t('howToPlay')}</button>
      <button type="button" onClick={() => leave(false)}>{t.t('backHome')}</button>
    </div>
  </section>;
}
