// Shared pieces of the interface: translation context, dialogs, character art and the town circle.
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { Translator, UiKey } from '../shared/i18n';
import { TEAM_ICON, isEvilTeam } from '../shared/roles';
import type { Jinx, Msg, Role } from '../shared/schema';
import { OFFICIAL_SITE } from '../shared/script';

export const I18n = createContext<Translator | null>(null);
export function useT() {
  const value = useContext(I18n);
  if (!value) throw new Error('I18n missing');
  return value;
}

export function Dialog({ title, close, children, wide = false }: { title: string; close?: (() => void) | undefined; children: ReactNode; wide?: boolean }) {
  const t = useT();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  function dismiss() {
    if (!close) return;
    dialog.current?.close();
    close();
  }
  return <dialog ref={dialog} className={wide ? 'wide' : undefined} aria-labelledby="dialog-title"
    onCancel={(event) => { event.preventDefault(); dismiss(); }}
    onClick={(event) => { if (event.target === event.currentTarget) dismiss(); }}>
    <div className="dialog-body">
      <div className="row">
        <h2 id="dialog-title" className="grow">{title}</h2>
        {close && <button type="button" className="icon-button" aria-label={t.t('close')} onClick={dismiss}>✕</button>}
      </div>
      {children}
    </div>
  </dialog>;
}

// Official art comes only from this app's own copy of the release (NFR-LIC-3, NFR-ENV-6).
export const localArt = (url: string) => (url.startsWith(OFFICIAL_SITE) ? `/official/${url.slice(OFFICIAL_SITE.length)}` : url);

export function RoleArt({ role, evil, size = 'md' }: { role: Role | null | undefined; evil?: boolean | undefined; size?: 'sm' | 'md' | 'lg' }) {
  const [failed, setFailed] = useState(false);
  if (!role) return <span className={`art art-${size}`} aria-hidden="true">❔</span>;
  const images = role.image.filter((url) => /^https?:\/\//.test(url));
  const wantEvil = evil ?? isEvilTeam(role.team);
  const source = images.length && !failed ? localArt(wantEvil && images[1] ? images[1] : images[0]!) : null;
  return source
    ? <img className={`art art-${size}`} src={source} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
    : <span className={`art art-${size}`} aria-hidden="true">{role.icon || TEAM_ICON[role.team]}</span>;
}

export const roleName = (t: Translator, role: Role | null | undefined) => (role ? t.roleName(role.id, role.name, role.imported) : '?');
export const roleAbility = (t: Translator, role: Role) => t.roleAbility(role.id, role.ability, role.imported);

export function Pill({ tone = '', children }: { tone?: string; children: ReactNode }) {
  return <span className={`pill ${tone}`}>{children}</span>;
}

export function TeamPill({ role }: { role: Role }) {
  const t = useT();
  const tone = isEvilTeam(role.team) ? 'evil' : role.team === 'townsfolk' || role.team === 'outsider' ? 'good' : '';
  return <Pill tone={tone}>{TEAM_ICON[role.team]} {t.team(role.team)}</Pill>;
}

export function MsgText({ msg }: { msg: Msg }) {
  const t = useT();
  return <>{t.msg(msg)}</>;
}

// The character card: art, team, ability and any jinxes with other characters on the script.
export function RoleCard({ role, jinxes = [], close }: { role: Role; jinxes?: Jinx[]; close: () => void }) {
  const t = useT();
  const evil = isEvilTeam(role.team);
  const related = jinxes.filter((jinx) => jinx.a === role.id || jinx.b === role.id);
  return <Dialog title={roleName(t, role)} close={close}>
    <div className={`infocard ${evil ? 'evil' : role.team === 'townsfolk' || role.team === 'outsider' ? 'good' : 'neutral'}`}>
      <div className="infoart"><RoleArt role={role} size="lg" /></div>
      <p><TeamPill role={role} /></p>
      <p>{roleAbility(t, role)}</p>
      {related.length > 0 && <>
        <h3>{t.t('jinxes')}</h3>
        {related.map((jinx) => <p key={`${jinx.a}-${jinx.b}`} className="small"><b>{jinx.aName} + {jinx.bName}:</b> {jinx.reason}</p>)}
      </>}
    </div>
  </Dialog>;
}

export function RoleButton({ role, jinxes, children, className = '' }: { role: Role; jinxes?: Jinx[]; children?: ReactNode; className?: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className={`role-button ${className}`} onClick={() => setOpen(true)} aria-label={t.t('aboutCharacter', { name: roleName(t, role) })}>
      <RoleArt role={role} size="sm" />
      <span className="role-button-text"><b>{roleName(t, role)}</b>{children}</span>
      <span className="info" aria-hidden="true">i</span>
    </button>
    {open && <RoleCard role={role} jinxes={jinxes ?? []} close={() => setOpen(false)} />}
  </>;
}

export interface CircleSeat {
  pid: string;
  name: string;
  alive: boolean;
  label?: string | undefined;
  tone?: string | undefined;
  mark?: string | undefined;
}

// Seats around a circle, clockwise from the top, the way the players sit.
export function TownCircle({ seats, me, selected = [], onPick, center, big = false }: {
  seats: CircleSeat[]; me?: string | undefined; selected?: string[]; onPick?: ((pid: string) => void) | undefined; center?: ReactNode; big?: boolean;
}) {
  const t = useT();
  return <div className={`circle ${big ? 'big' : ''}`} role="group" aria-label={t.t('townSquare')}>
    {seats.map((seat, index) => {
      const angle = (index / Math.max(1, seats.length)) * 2 * Math.PI - Math.PI / 2;
      const style = { left: `${50 + 42 * Math.cos(angle)}%`, top: `${50 + 42 * Math.sin(angle)}%` };
      const classes = ['chip', seat.alive ? '' : 'dead', seat.pid === me ? 'me' : '', selected.includes(seat.pid) ? 'sel' : '', seat.tone ?? ''].join(' ');
      const label = `${index + 1}. ${seat.name}${seat.alive ? '' : ` (${t.t('dead')})`}${seat.label ? ` · ${seat.label}` : ''}`;
      const content = <>
        <b aria-hidden="true">{seat.mark ?? (seat.alive ? index + 1 : '💀')}</b>
        <span>{seat.name}</span>
        {seat.label && <small>{seat.label}</small>}
      </>;
      return onPick
        ? <button type="button" key={seat.pid} className={classes} style={style} aria-label={label} aria-pressed={selected.includes(seat.pid)} onClick={() => onPick(seat.pid)}>{content}</button>
        : <div key={seat.pid} className={classes} style={style} aria-label={label}>{content}</div>;
    })}
    {center && <div className="circle-mid">{center}</div>}
  </div>;
}

export function Tabs<T extends string>({ tabs, active, onChange }: { tabs: { id: T; icon: string; label: UiKey; badge?: number }[]; active: T; onChange: (tab: T) => void }) {
  const t = useT();
  return <nav className="tabs" aria-label={t.t('sections')}>
    {tabs.map((tab) => <button key={tab.id} type="button" className={tab.id === active ? 'active' : ''} aria-current={tab.id === active ? 'page' : undefined} onClick={() => onChange(tab.id)}>
      <span className="ic" aria-hidden="true">{tab.icon}</span>{t.t(tab.label)}
      {tab.badge ? <span className="badge">{tab.badge}</span> : null}
    </button>)}
  </nav>;
}

export function Time({ ts }: { ts: number }) {
  const t = useT();
  return <time dateTime={new Date(ts).toISOString()}>{new Intl.DateTimeFormat(t.language, { hour: '2-digit', minute: '2-digit' }).format(ts)}</time>;
}
