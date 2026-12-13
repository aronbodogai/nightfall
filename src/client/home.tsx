import { useState } from 'react';
import type { ErrorCode, Session } from '../shared/protocol';
import { createRoom, joinRoom } from './api';
import type { Sessions } from './app';
import { useT } from './ui';

const VERSION = '2.0.0';
const cleanCode = (value: string) => value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);

export function Home({ tvMode, requested, sessions, enter, report }: {
  tvMode: boolean; requested: string; sessions: Sessions; enter: (session: Session) => void; report: (code: ErrorCode) => void;
}) {
  const t = useT();
  const [name, setName] = useState(() => localStorage.getItem('nightfall.name') ?? '');
  const [code, setCode] = useState(cleanCode(requested));
  const [pairing, setPairing] = useState('');
  const [agents, setAgents] = useState(true);
  const [busy, setBusy] = useState(false);
  const saved = Object.values(sessions);

  async function run(task: () => Promise<{ ok: true; data: Session } | { ok: false; code: ErrorCode }>) {
    setBusy(true);
    const reply = await task();
    setBusy(false);
    if (reply.ok) enter(reply.data);
    else report(reply.code);
  }
  function join(role: 'player' | 'spectator') {
    const trimmed = name.trim();
    if (role === 'player') localStorage.setItem('nightfall.name', trimmed);
    void run(() => joinRoom(code, role === 'player' ? trimmed : trimmed || t.t('spectator'), role));
  }

  if (tvMode) {
    return <main className="wrap narrow">
      <div className="card stack">
        <h1>{t.t('tvTitle')}</h1>
        <p className="muted">{t.t('tvHelp')}</p>
        <label htmlFor="tv-code">{t.t('roomCode')}</label>
        <input id="tv-code" className="code-input" autoComplete="off" value={code} onChange={(event) => setCode(cleanCode(event.currentTarget.value))} />
        <label htmlFor="tv-pair">{t.t('pairingCode')}</label>
        <input id="tv-pair" inputMode="numeric" autoComplete="one-time-code" value={pairing} onChange={(event) => setPairing(event.currentTarget.value.replace(/\D/g, '').slice(0, 6))} />
        <button type="button" className="primary block" disabled={busy || code.length !== 4 || pairing.length !== 6}
          onClick={() => void run(() => joinRoom(code, 'TV', 'tv', pairing))}>{t.t('pairTv')}</button>
      </div>
    </main>;
  }

  return <main className="wrap narrow">
    <section className="hero">
      <img src="/favicon.svg" alt="" width="72" height="72" />
      <h1>Nightfall</h1>
      <p className="muted">{t.t('tagline')}</p>
    </section>
    <form className="card stack" onSubmit={(event) => { event.preventDefault(); join('player'); }}>
      <h2>{t.t('joinGame')}</h2>
      <label htmlFor="join-name">{t.t('yourName')}</label>
      <input id="join-name" autoComplete="nickname" maxLength={24} value={name} onChange={(event) => setName(event.currentTarget.value)} />
      <label htmlFor="join-code">{t.t('roomCode')}</label>
      <input id="join-code" className="code-input" autoComplete="off" autoCapitalize="characters" value={code} onChange={(event) => setCode(cleanCode(event.currentTarget.value))} />
      <button type="submit" className="primary block" disabled={busy || code.length !== 4 || !name.trim()}>{t.t('join')}</button>
      <button type="button" className="block" disabled={busy || code.length !== 4} onClick={() => join('spectator')}>{t.t('watch')}</button>
    </form>
    <section className="card stack">
      <h2>{t.t('storyteller')}</h2>
      <p className="small muted">{t.t('storytellerHelp')}</p>
      <label className="check"><input type="checkbox" checked={agents} onChange={(event) => setAgents(event.currentTarget.checked)} /> {t.t('allowAgents')}</label>
      <button type="button" className="primary block" disabled={busy} onClick={() => void run(() => createRoom(agents))}>{t.t('createRoom')}</button>
      <a className="small" href="/tv">{t.t('openTv')}</a>
    </section>
    {saved.length > 0 && <section className="card stack">
      <h2>{t.t('yourRooms')}</h2>
      {saved.map((session) => <button type="button" key={`${session.code}:${session.role}`} className="block" onClick={() => enter(session)}>
        {session.code} · {t.t(session.role === 'host' ? 'storyteller' : session.role === 'player' ? 'player' : session.role === 'tv' ? 'tv' : 'spectator')}
      </button>)}
    </section>}
    <footer className="footer small muted">
      <p>{t.t('credit')} <a href="/official/NOTICE.md" target="_blank" rel="noopener">{t.t('licenceNotice')}</a></p>
      <p>{t.t('narrationCredit')}</p>
      <p>Nightfall {VERSION} · <a href="https://github.com/aronbodogai/nightfall" target="_blank" rel="noopener">GitHub</a></p>
    </footer>
  </main>;
}
