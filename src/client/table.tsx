// Public pieces of the table, shared by player phones, spectators and the TV board.
import type { ReactNode } from 'react';
import type { Translator } from '../shared/i18n';
import { CORE_TEAMS } from '../shared/roles';
import type { PublicView } from '../shared/views';
import { MsgText, RoleButton, useT, type CircleSeat } from './ui';

export function seatsOf(view: Pick<PublicView, 'seats' | 'script' | 'block' | 'vote'>, t: Translator): CircleSeat[] {
  const travellers = view.script.travellers;
  return view.seats.map((seat) => {
    const traveller = seat.travellerRole ? travellers.find((role) => role.id === seat.travellerRole) : null;
    const hand = view.vote?.raised[seat.pid];
    return {
      pid: seat.pid,
      name: `${seat.name}${seat.kind === 'agent' ? ' 🤖' : ''}`,
      alive: seat.alive,
      label: [traveller ? `🧳 ${t.roleName(traveller.id, traveller.name, traveller.imported)}` : seat.traveller ? '🧳' : '', !seat.alive ? (seat.ghostVote ? '👻' : '') : '', hand ? '✋' : '', seat.left ? '⏏' : '']
        .filter(Boolean).join(' ') || undefined,
      tone: view.block?.pid === seat.pid ? 'block' : hand ? 'hand' : undefined,
    };
  });
}

export function Announcement({ view }: { view: Pick<PublicView, 'announce' | 'winner'> }) {
  if (!view.announce || (typeof view.announce === 'string' && !view.announce)) return null;
  return <div className={`banner ${view.winner === 'good' ? 'good' : view.winner === 'evil' ? 'evil' : ''}`} role="status" aria-live="polite"><MsgText msg={view.announce} /></div>;
}

export function VoteCard({ view, name, children }: { view: PublicView; name: (pid: string) => string; children?: ReactNode }) {
  const t = useT();
  const vote = view.vote;
  if (!vote) return null;
  return <div className="card stack vote" aria-live="polite">
    <h2>{vote.kind === 'exile'
      ? t.t('exileOf', { name: name(vote.nominee) })
      : t.t('voteOn', { a: vote.nominator ? name(vote.nominator) : '?', b: name(vote.nominee) })}</h2>
    <div className="votebig">✋ {t.number(vote.hands)} / {t.number(vote.need)}</div>
    <p className="small muted center">{t.t(vote.kind === 'exile' ? 'exileNeed' : 'voteNeed', { n: vote.need })}</p>
    <div className="hands">
      {view.seats.map((seat) => {
        const eligible = vote.eligible.includes(seat.pid);
        const raised = vote.raised[seat.pid] === true;
        return <div key={seat.pid} className={`hand ${raised ? 'yes' : 'no'} ${eligible ? '' : 'novote'}`}>
          <span>{seat.name}</span><b>{raised ? `✋ ${t.t('yes')}` : eligible ? '—' : t.t('noVote')}</b>
        </div>;
      })}
    </div>
    {children}
  </div>;
}

export function Nominations({ view, name }: { view: PublicView; name: (pid: string) => string }) {
  const t = useT();
  if (!view.nominations.length) return null;
  return <div className="card stack">
    <h3>{t.t('todaysVotes')}</h3>
    {view.nominations.map((entry, index) => <div key={index} className="row small">
      <span className="grow">{entry.nominator ? name(entry.nominator) : '—'} → <b>{name(entry.nominee)}</b>
        <span className="muted"> {entry.voters.length ? `✋ ${entry.voters.join(', ')}` : t.t('noHands')}</span></span>
      <span className={`pill ${view.block?.pid === entry.nominee ? 'evil' : ''}`}>{t.number(entry.votes)} / {t.number(view.threshold)}</span>
    </div>)}
  </div>;
}

export function ScriptList({ script, mine }: { script: PublicView['script']; mine?: string | undefined }) {
  const t = useT();
  return <section className="stack">
    <h2>{script.builtin ? t.t('builtinSet') : script.name}</h2>
    {script.author && <p className="small muted">{t.t('byAuthor', { author: script.author })}</p>}
    {[...CORE_TEAMS, 'traveller' as const, 'fabled' as const].map((team) => {
      const roles = team === 'traveller' ? script.travellers : team === 'fabled' ? script.fabled : script.roles.filter((role) => role.team === team);
      if (!roles.length) return null;
      return <div key={team} className="card">
        <h3>{t.team(team, true)}</h3>
        <div className="role-list">{roles.map((role) => <RoleButton key={role.id} role={role} jinxes={script.jinxes} className={role.id === mine ? 'mine' : ''} />)}</div>
      </div>;
    })}
    {script.bootlegger.length > 0 && <div className="card"><h3>{t.t('houseRules')}</h3>{script.bootlegger.map((rule, index) => <p key={index} className="small">{rule}</p>)}</div>}
    {script.jinxes.length > 0 && <div className="card"><h3>{t.t('jinxes')}</h3>{script.jinxes.map((jinx) => <p key={`${jinx.a}-${jinx.b}`} className="small"><b>{jinx.aName} + {jinx.bName}:</b> {jinx.reason}</p>)}</div>}
    {!script.builtin && <p className="small muted">{t.t('credit')}</p>}
  </section>;
}
