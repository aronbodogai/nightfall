import { useCallback, useEffect, useMemo, useState } from 'react';
import { languageNames, languages, translator, type Language } from '../shared/i18n';
import type { ErrorCode, Session } from '../shared/protocol';
import { Board } from './board';
import { useRoom } from './connection';
import { Home } from './home';
import { HostScreen } from './host';
import { PlayerScreen } from './player';
import { RulesDialog } from './rules';
import { I18n, useT } from './ui';

const store = {
  get<T>(key: string, fallback: T): T {
    try {
      const value = localStorage.getItem(key);
      return value === null ? fallback : JSON.parse(value) as T;
    } catch {
      return fallback;
    }
  },
  set(key: string, value: unknown) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* Private mode: nothing is remembered. */ }
  },
};
export { store };

function initialLanguage(): Language {
  const saved = store.get<string>('nightfall.lang', '');
  if ((languages as readonly string[]).includes(saved)) return saved as Language;
  return /^hu\b/i.test(navigator.language) ? 'hu' : 'en';
}
type Theme = 'dark' | 'light';
const initialTheme = (): Theme => store.get<Theme | ''>('nightfall.theme', '') || (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');

export type Sessions = Record<string, Session>;
const sessionKey = 'nightfall.sessions';
// One device can hold several seats in the same room (a Storyteller testing with a second tab, a TV).
const seatKey = (session: Pick<Session, 'code' | 'role'>) => `${session.code}:${session.role}`;
function pickSession(sessions: Sessions, code: string): Session | null {
  if (!code) return null;
  const role = location.pathname === '/host' || location.pathname === '/host.html' ? 'host' : location.pathname === '/tv' ? 'tv' : null;
  const mine = Object.values(sessions).filter((session) => session.code === code);
  return (role ? mine.find((session) => session.role === role) : mine.find((session) => session.role !== 'host' && session.role !== 'tv')) ?? null;
}

export function App() {
  const [language, setLanguage] = useState(initialLanguage);
  const [theme, setTheme] = useState(initialTheme);
  const [sessions, setSessions] = useState<Sessions>(() => store.get(sessionKey, {}));
  const params = new URLSearchParams(location.search);
  const requested = params.get('room')?.toUpperCase() ?? '';
  const [active, setActive] = useState<Session | null>(() => pickSession(sessions, requested));
  const [toast, setToast] = useState('');
  const [rules, setRules] = useState(false);
  const t = useMemo(() => translator(language), [language]);
  const tvMode = location.pathname === '/tv';

  useEffect(() => {
    document.documentElement.lang = language;
    store.set('nightfall.lang', language);
  }, [language]);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'light' ? '#f6f1e7' : '#121016');
    store.set('nightfall.theme', theme);
  }, [theme]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(''), 4000);
    return () => clearTimeout(timer);
  }, [toast]);
  // Uncaught errors show a toast with a code (NFR-OBS-3).
  useEffect(() => {
    const show = (event: ErrorEvent | PromiseRejectionEvent) => {
      console.error(JSON.stringify({ event: 'client_error', code: active?.code ?? null }), 'reason' in event ? event.reason : event.error);
      setToast(`${t.error('internal')} (client_error)`);
    };
    addEventListener('error', show);
    addEventListener('unhandledrejection', show);
    return () => { removeEventListener('error', show); removeEventListener('unhandledrejection', show); };
  }, [active, t]);

  const enter = useCallback((session: Session) => {
    setSessions((current) => {
      const next = { ...current, [seatKey(session)]: session };
      store.set(sessionKey, next);
      return next;
    });
    setActive(session);
    history.replaceState(null, '', `${session.role === 'host' ? '/host' : session.role === 'tv' ? '/tv' : '/'}?room=${session.code}`);
  }, []);
  const leave = useCallback((forget: boolean) => {
    if (active && forget) {
      setSessions((current) => {
        const { [seatKey(active)]: _gone, ...next } = current;
        store.set(sessionKey, next);
        return next;
      });
    }
    setActive(null);
    history.replaceState(null, '', tvMode ? '/tv' : '/');
  }, [active, tvMode]);

  const barProps: BarProps = { language, setLanguage, theme, setTheme, openRules: () => setRules(true) };
  return <I18n.Provider value={t}>
    {active
      ? <Room key={`${active.code}:${active.token}`} session={active} barProps={barProps} report={(code) => setToast(t.error(code))} leave={leave} openRules={() => setRules(true)} />
      : <><TopBar {...barProps} /><Home tvMode={tvMode} requested={requested} sessions={sessions} enter={enter} report={(code) => setToast(t.error(code))} /></>}
    {rules && <RulesDialog language={language} gate={false} close={() => setRules(false)} />}
    {toast && <div className="toast" role="status">{toast}</div>}
  </I18n.Provider>;
}

interface BarProps { language: Language; setLanguage: (value: Language) => void; theme: Theme; setTheme: (value: Theme) => void; openRules: () => void }
function TopBar({ language, setLanguage, theme, setTheme, openRules, status, title }: BarProps & { status?: 'on' | 'off' | undefined; title?: string | undefined }) {
  const t = useT();
  return <header className="topbar">
    {status && <span className={`dot ${status}`} role="img" aria-label={t.t(status === 'on' ? 'connected' : 'reconnecting')} />}
    <span className="title">{title ?? 'Nightfall'}</span>
    <button type="button" className="sm ghost" onClick={openRules}>{t.t('howToPlay')}</button>
    <button type="button" className="icon-button" aria-label={t.t(theme === 'dark' ? 'lightTheme' : 'darkTheme')} title={t.t(theme === 'dark' ? 'lightTheme' : 'darkTheme')}
      onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}><span aria-hidden="true">{theme === 'dark' ? '☀' : '☾'}</span></button>
    <select className="langpick" aria-label={t.t('language')} value={language} onChange={(event) => setLanguage(event.currentTarget.value as Language)}>
      {languages.map((code) => <option key={code} value={code}>{languageNames[code]}</option>)}
    </select>
  </header>;
}

function Room({ session, barProps, report, leave, openRules }: {
  session: Session; barProps: BarProps; report: (code: ErrorCode) => void; leave: (forget: boolean) => void; openRules: () => void;
}) {
  const t = useT();
  const { view, status, send, pairing, retry } = useRoom(session, report);
  // Players see the rules on entering each room; a Storyteller who has read them once is not stopped again.
  const gateKey = session.role === 'host' ? 'nightfall.rules.host' : `nightfall.rules.${session.code}`;
  const [gate, setGate] = useState(() => session.role !== 'tv' && !store.get(gateKey, false));
  const closeGate = () => { store.set(gateKey, true); setGate(false); };
  const header = <TopBar {...barProps} status={status === 'connected' ? 'on' : 'off'} title={`Nightfall · ${session.code}`} />;
  if (status === 'replaced' || status === 'kicked' || status === 'expired') {
    return <>{header}<main className="wrap"><div className="card stack">
      <h1>{t.t(status === 'replaced' ? 'openElsewhere' : status === 'kicked' ? 'removedFromGame' : 'roomClosed')}</h1>
      {status === 'replaced' && <button type="button" className="primary block" onClick={retry}>{t.t('useHere')}</button>}
      <button type="button" className="block" onClick={() => leave(status !== 'replaced')}>{t.t('backHome')}</button>
    </div></main></>;
  }
  return <>
    {header}
    {status !== 'connected' && <div className="netbanner" role="status">{t.error('offline')}</div>}
    {!view ? <main className="wrap"><p className="muted">{t.t('connecting')}</p></main>
      : view.kind === 'host' ? <HostScreen view={view} send={send} pairing={pairing} code={session.code} token={session.token} leave={leave} openRules={openRules} />
        : view.kind === 'player' ? <PlayerScreen view={view} send={send} code={session.code} leave={leave} />
          : <Board view={view} code={session.code} tv={session.role === 'tv'} leave={leave} />}
    {gate && <RulesDialog language={t.language} gate close={closeGate} />}
  </>;
}
