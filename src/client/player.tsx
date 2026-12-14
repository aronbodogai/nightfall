import { useEffect, useState } from 'react';
import { isEvilTeam } from '../shared/roles';
import type { PlayerView } from '../shared/views';
import type { Input } from './connection';
import { Announcement, Nominations, ScriptList, VoteCard, seatsOf } from './table';
import { MsgText, RoleArt, RoleButton, Tabs, Time, TownCircle, roleAbility, roleName, useT } from './ui';

type Tab = 'town' | 'me' | 'script' | 'inbox' | 'notes';

export function PlayerScreen({ view, send, code, leave }: { view: PlayerView; send: (input: Input) => boolean; code: string; leave: (forget: boolean) => void }) {
  const t = useT();
  const { me } = view;
  const [tab, setTab] = useState<Tab>('town');
  const [seen, setSeen] = useState(me.msgs.length);
  const unread = Math.max(0, me.msgs.length - seen);
  useEffect(() => { if (tab === 'inbox') setSeen(me.msgs.length); }, [tab, me.msgs.length]);
  // A choice from the Storyteller always comes to the front.
  useEffect(() => { if (me.prompt) setTab('me'); }, [me.prompt?.id]);

  return <>
    <main className="wrap">
      {me.prompt && tab !== 'me' && <button type="button" className="banner block" onClick={() => setTab('me')}>🌙 {t.t('promptWaiting')}</button>}
      {tab === 'town' && <Town view={view} send={send} />}
      {tab === 'me' && <Me view={view} send={send} />}
      {tab === 'script' && <ScriptList script={view.script} mine={me.role?.id} />}
      {tab === 'inbox' && <section className="stack">
        <h2>{t.t('inbox')}</h2>
        {me.msgs.length === 0 && <p className="muted">{t.t('noMessages')}</p>}
        {[...me.msgs].reverse().map((entry, index) => <div key={`${entry.ts}-${index}`} className="msg"><Time ts={entry.ts} /><MsgText msg={entry.text} /></div>)}
      </section>}
      {tab === 'notes' && <Notes code={code} />}
      {tab === 'notes' && <div className="card stack">
        <button type="button" className="block danger" onClick={() => { if (confirm(t.t('leaveConfirm'))) { send({ type: 'leave' }); leave(true); } }}>{t.t('leaveRoom')}</button>
      </div>}
    </main>
    <Tabs<Tab> active={tab} onChange={setTab} tabs={[
      { id: 'town', icon: '🏘', label: 'town' },
      { id: 'me', icon: '🎭', label: 'character', badge: me.prompt ? 1 : 0 },
      { id: 'script', icon: '📜', label: 'script' },
      { id: 'inbox', icon: '✉', label: 'inbox', badge: unread },
      { id: 'notes', icon: '📝', label: 'notes' },
    ]} />
  </>;
}

function Town({ view, send }: { view: PlayerView; send: (input: Input) => boolean }) {
  const t = useT();
  const { me } = view;
  const [target, setTarget] = useState<string | null>(null);
  const day = view.phase === 'day';
  const name = (pid: string) => view.seats.find((seat) => seat.pid === pid)?.name ?? '?';
  return <section className="stack">
    {(view.phase === 'lobby' || !me.seated) && <div className="banner">{t.t(view.phase === 'lobby' ? 'waitingLobby' : 'waitingSeat')}</div>}
    <Announcement view={view} />
    <TownCircle seats={seatsOf(view, t)} me={me.pid} selected={target ? [target] : []} onPick={day && me.seated ? (pid) => setTarget(target === pid ? null : pid) : undefined}
      center={<PhaseLabel view={view} />} />
    {view.vote && <VoteCard view={view} name={name}>
      {me.canVote
        ? <div className="grid2">
          <button type="button" className={me.myVote === true ? 'okb' : ''} aria-pressed={me.myVote === true} onClick={() => send({ type: 'vote', yes: true })}>✋ {t.t('handUp')}</button>
          <button type="button" className={me.myVote === false ? 'primary' : ''} aria-pressed={me.myVote === false} onClick={() => send({ type: 'vote', yes: false })}>{t.t('handDown')}</button>
        </div>
        : me.seated && <p className="small muted">{t.t('cannotVote')}</p>}
    </VoteCard>}
    {day && me.seated && <div className="card stack">
      {me.request
        ? <div className="row"><span className="grow">{t.t(me.request.kind === 'nominate' ? 'requestNominate' : me.request.kind === 'exile' ? 'requestExile' : 'requestDuel', { name: name(me.request.target) })}</span>
          <button type="button" className="sm" onClick={() => send({ type: 'cancel_request' })}>{t.t('cancel')}</button></div>
        : <>
          <p className="small muted">{target ? t.t('selected', { name: name(target) }) : t.t('tapToPick')}</p>
          <div className="grid2">
            <button type="button" className="primary" disabled={!target || !me.canNominate || !me.nominatable.includes(target)} onClick={() => target && send({ type: 'nominate', target })}>{t.t('nominate')}</button>
            <button type="button" disabled={!target || !me.exilable.includes(target)} onClick={() => target && send({ type: 'exile', target })}>{t.t('callExile')}</button>
          </div>
          {me.canDuel && <button type="button" className="block" disabled={!target || target === me.pid} onClick={() => target && send({ type: 'duel', target })}>⚔ {t.t('challenge')}</button>}
          {!view.nomsOpen && <p className="small muted">{t.t('nomsClosedHint')}</p>}
        </>}
    </div>}
    <Nominations view={view} name={name} />
    {view.reveal && <RevealList view={view} />}
  </section>;
}

export function PhaseLabel({ view }: { view: Pick<PlayerView, 'phase' | 'day' | 'night' | 'block' | 'seats'> }) {
  const t = useT();
  const blocked = view.block ? view.seats.find((seat) => seat.pid === view.block?.pid)?.name : null;
  return <div>
    <div className="phase">{view.phase === 'night' ? `🌙 ${t.t('nightN', { n: view.night })}` : view.phase === 'day' ? `☀ ${t.t('dayN', { n: view.day })}` : view.phase === 'over' ? t.t('gameOver') : t.t('lobby')}</div>
    {blocked && <div className="small">⚖ {t.t('onBlock', { name: blocked, n: view.block?.votes ?? 0 })}</div>}
  </div>;
}

function Me({ view, send }: { view: PlayerView; send: (input: Input) => boolean }) {
  const t = useT();
  const { me } = view;
  const [shown, setShown] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  useEffect(() => setPicked([]), [me.prompt?.id]);
  const prompt = me.prompt;
  const toggle = (pid: string) => {
    if (!prompt) return;
    if (prompt.notSelf && pid === me.pid) return;
    setPicked((current) => current.includes(pid) ? current.filter((id) => id !== pid) : [...current, pid].slice(-Math.max(1, prompt.max)));
  };
  const role = me.role;
  const evil = me.evil ?? (role ? isEvilTeam(role.team) : false);
  return <section className="stack">
    {prompt && <div className="card stack prompt">
      <h2>🌙 <MsgText msg={prompt.role} /></h2>
      <p><MsgText msg={prompt.ability} /></p>
      <p className="small muted">{t.t('chooseN', { min: prompt.min, max: prompt.max })}</p>
      <TownCircle seats={seatsOf(view, t)} me={me.pid} selected={picked} onPick={toggle} />
      <button type="button" className="primary block" disabled={picked.length < prompt.min || picked.length > prompt.max}
        onClick={() => send({ type: 'answer', promptId: prompt.id, targets: picked })}>{t.t('confirmChoice')}</button>
    </div>}
    {!role ? <div className="rolecard hidden">{t.t(view.phase === 'lobby' ? 'noCharacterYet' : 'noCharacter')}</div>
      : <button type="button" className={`rolecard ${shown ? (evil ? 'evil' : 'good') : 'hidden'}`} aria-pressed={shown} onClick={() => setShown(!shown)}>
        {shown ? <>
          <div className="big"><RoleArt role={role} evil={evil} size="lg" /></div>
          <div className="rname">{roleName(t, role)}</div>
          <p>{roleAbility(t, role)}</p>
          <p><b>{t.t(evil ? 'youAreEvil' : 'youAreGood')}</b></p>
          <p className="small muted">{t.t('tapToHide')}</p>
        </> : <span>{t.t('tapToReveal')}</span>}
      </button>}
    {shown && me.evilInfo && <div className="banner evil stack">
      <h3>{t.t('evilTeam')}</h3>
      {me.evilInfo.demon && <p>{t.t('demonIs', { names: me.evilInfo.demon.join(', ') || '—' })}</p>}
      {me.evilInfo.minions && <p>{t.t('minionsAre', { names: me.evilInfo.minions.join(', ') || '—' })}</p>}
      {me.evilInfo.bluffs && <p>{t.t('bluffs')}: {me.evilInfo.bluffs.map((bluff, index) => <span key={index}>{t.roleName(bluff.role, bluff.n, bluff.i)}{index < (me.evilInfo?.bluffs?.length ?? 0) - 1 ? ', ' : ''}</span>)}</p>}
    </div>}
    {role && <RoleButton role={role} jinxes={view.script.jinxes} />}
    <div className="card small">
      <p>{me.alive ? t.t('youAreAlive') : me.ghostVote && view.ghostVotes ? t.t('youAreDeadGhost') : t.t('youAreDeadNoVote')}</p>
    </div>
  </section>;
}

export function RevealList({ view }: { view: Pick<PlayerView, 'reveal' | 'script'> }) {
  const t = useT();
  const all = [...view.script.roles, ...view.script.travellers, ...view.script.fabled];
  const find = (id: string | null) => all.find((role) => role.id === id) ?? null;
  return <div className="card stack">
    <h2>{t.t('reveal')}</h2>
    {view.reveal?.map((entry) => {
      const role = find(entry.role);
      return <div key={entry.pid} className="roleline">
        <span className="ri"><RoleArt role={role} evil={entry.evil} size="sm" /></span>
        <div><b>{entry.name}</b> · {role ? roleName(t, role) : entry.role ?? '?'} <span className={`pill ${entry.evil ? 'evil' : 'good'}`}>{t.t(entry.evil ? 'evil' : 'good')}</span>
          {entry.thought && <div className="small muted">{t.t('thoughtTheyWere', { role: roleName(t, find(entry.thought)) })}</div>}</div>
      </div>;
    })}
  </div>;
}

function Notes({ code }: { code: string }) {
  const t = useT();
  const key = `nightfall.notes.${code}`;
  const [text, setText] = useState(() => localStorage.getItem(key) ?? '');
  return <section className="stack">
    <h2>{t.t('notes')}</h2>
    <p className="small muted">{t.t('notesHelp')}</p>
    <textarea aria-label={t.t('notes')} rows={12} value={text} onChange={(event) => { setText(event.currentTarget.value); localStorage.setItem(key, event.currentTarget.value); }} />
  </section>;
}
