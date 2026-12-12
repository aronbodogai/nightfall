// The public town square for spectators and TVs (readable from 3 m on a 1920×1080 screen).
import type { AudienceView } from '../shared/views';
import { PhaseLabel, RevealList } from './player';
import { Announcement, Nominations, ScriptList, VoteCard, seatsOf } from './table';
import { TownCircle, useT } from './ui';

export function Board({ view, code, tv, leave }: { view: AudienceView; code: string; tv: boolean; leave: (forget: boolean) => void }) {
  const t = useT();
  const name = (pid: string) => view.seats.find((seat) => seat.pid === pid)?.name ?? '?';
  const alive = view.seats.filter((seat) => seat.alive).length;
  return <main className={`board ${tv ? 'tv' : ''}`}>
    <section className="board-main">
      <Announcement view={view} />
      <TownCircle big seats={seatsOf(view, t)} center={<PhaseLabel view={view} />} />
      <p className="center muted">{t.t('aliveCount', { alive, total: view.seats.length })} · {t.t('voteNeed', { n: view.threshold })}
        {view.phase === 'lobby' && <> · {t.t('joinWithCode')} <b className="code">{code}</b></>}</p>
      {!view.storytellerOnline && <p className="center small muted">{t.t('storytellerAway')}</p>}
    </section>
    <aside className="board-side stack">
      {view.vote && <VoteCard view={view} name={name} />}
      <Nominations view={view} name={name} />
      {view.reveal && <RevealList view={view} />}
      {view.waiting.length > 0 && <div className="card small">{t.t('waitingPlayers')}: {view.waiting.map((entry) => entry.name).join(', ')}</div>}
      {!tv && <ScriptList script={view.script} />}
      {tv && view.script.fabled.length > 0 && <ScriptList script={{ ...view.script, roles: [], travellers: [] }} />}
      {!tv && <button type="button" className="block" onClick={() => leave(true)}>{t.t('leaveRoom')}</button>}
    </aside>
  </main>;
}
