// The Storyteller's script import: official editions and community scripts from the bundled copy of The
// Pandemonium Institute's release (NFR-GAME-3), or the Storyteller's own Script Tool JSON. Parsing runs here;
// the server validates the result (NFR-GAME-2). The character library is kept on this device.
import { useEffect, useState } from 'react';
import type { UiKey } from '../shared/i18n';
import type { Script } from '../shared/schema';
import { ScriptError, parseLibrary, parseWithDjinn, type Library } from '../shared/script';
import { Dialog, useT } from './ui';

const libraryKey = 'nightfall.library';
const EDITIONS = [['tb', 'Trouble Brewing'], ['bmr', 'Bad Moon Rising'], ['snv', 'Sects & Violets']] as const;
const OFFICIAL = 'https://release.botc.app';

function readLibrary(): Library {
  try {
    const value = JSON.parse(localStorage.getItem(libraryKey) ?? 'null') as Partial<Library> | null;
    return { roles: [], nightsheet: null, jinxes: {}, ...value };
  } catch {
    return { roles: [], nightsheet: null, jinxes: {} };
  }
}
function saveLibrary(library: Library) {
  try { localStorage.setItem(libraryKey, JSON.stringify(library)); } catch { /* Too large for this browser: kept for this session only. */ }
}
async function text(url: string) {
  let response: Response;
  try { response = await fetch(url); } catch { throw new ScriptError('not_json'); }
  if (!response.ok) throw new Error('download');
  return response.text();
}
const local = (path: string) => text(`/official${path}`);
async function loadOfficialLibrary(): Promise<Library> {
  const get = async (file: string) => parseLibrary(await local(`/resources/data/${file}`));
  const [roles, sheet, jinxes] = await Promise.all([get('roles.json'), get('nightsheet.json'), get('jinxes.json')]);
  const library: Library = {
    roles: roles.kind === 'roles' ? roles.data : [],
    nightsheet: sheet.kind === 'nightsheet' ? sheet.data : null,
    jinxes: jinxes.kind === 'jinxes' ? jinxes.data : {},
    source: 'official', at: Date.now(),
  };
  saveLibrary(library);
  return library;
}

type Community = { id: string; name: string; author: string };

export function ImportSheet({ current, use, close }: { current: Script | null; use: (script: Script | null) => void; close: () => void }) {
  const t = useT();
  const [library, setLibrary] = useState(readLibrary);
  const [community, setCommunity] = useState<Community[] | null>(null);
  const [mirror, setMirror] = useState<{ commit: string; syncedAt: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [url, setUrl] = useState('');
  const [pasted, setPasted] = useState('');
  const [libraryText, setLibraryText] = useState('');

  useEffect(() => {
    void local('/manifest.json').then((value) => setMirror(JSON.parse(value) as { commit: string; syncedAt: string })).catch(() => setMirror(null));
    void local('/wc25/data.json').then((value) => {
      const data = JSON.parse(value) as { scripts?: { id: unknown; name: unknown; author: unknown }[] };
      setCommunity((data.scripts ?? []).map((entry) => ({ id: String(entry.id).replace(/[^a-z0-9]/gi, ''), name: String(entry.name), author: String(entry.author ?? '') })));
    }).catch(() => setCommunity([]));
  }, []);

  const fail = (reason: unknown) => {
    const code = reason instanceof ScriptError ? reason.code : 'download';
    setError(t.t(`script_${code}` as UiKey));
  };
  async function task(work: () => Promise<void>) {
    setBusy(true);
    setError('');
    try { await work(); } catch (reason) { fail(reason); }
    setBusy(false);
  }
  const official = async () => (library.source === 'official' && library.roles.length ? library : loadOfficialLibrary().then((loaded) => { setLibrary(loaded); return loaded; }));
  const finish = (script: Script, source: Script['source']) => { use({ ...script, source }); close(); };

  return <Dialog title={t.t('importScript')} close={close} wide>
    {current && <p className="small">{t.t('currentScript')} <b>{current.name}</b>{current.source ? ` · ${current.source.label}` : ''}</p>}
    <h3>{t.t('officialScripts')}</h3>
    <div className="grid3">{EDITIONS.map(([id, name]) => <button key={id} type="button" className="primary" disabled={busy} onClick={() => void task(async () => {
      const lib = await official();
      const ids = lib.roles.filter((role) => role.edition === id).map((role) => String(role.id));
      finish(parseWithDjinn([{ id: '_meta', name, author: 'The Pandemonium Institute' }, ...ids], lib), { label: `release.botc.app · ${id}`, url: `${OFFICIAL}/resources/data/roles.json` });
    })}>{name}</button>)}</div>
    <h3>{t.t('communityScripts')}</h3>
    {community === null ? <p className="small muted">{t.t('loading')}</p>
      : <div className="grid2 scroll">{community.map((entry) => <button key={entry.id} type="button" className="scriptbtn" disabled={busy} onClick={() => void task(async () => {
        const lib = await official();
        const json = await local(`/wc25/${entry.id}/script.json`);
        finish(parseWithDjinn(json, lib), { label: `release.botc.app/wc25/${entry.id}`, url: `${OFFICIAL}/wc25/${entry.id}/script.json` });
      })}>{entry.name}{entry.author && <span>{entry.author}</span>}</button>)}</div>}
    <p className="small muted">{t.t('officialCredit')} {mirror ? t.t('mirrorInfo', { date: new Date(mirror.syncedAt).toLocaleDateString(t.language), commit: mirror.commit.slice(0, 7) }) : ''}</p>
    <p className="small"><a href="/official/NOTICE.md" target="_blank" rel="noopener">{t.t('licenceNotice')}</a></p>
    <hr />
    <h3>{t.t('ownScript')}</h3>
    <p className="small muted">{t.t('ownScriptHelp')}</p>
    <label htmlFor="script-url">{t.t('scriptUrl')}</label>
    <input id="script-url" type="url" placeholder="https://…/script.json" value={url} onChange={(event) => setUrl(event.currentTarget.value)} />
    <label htmlFor="script-file">{t.t('orFile')}</label>
    <input id="script-file" type="file" accept=".json,application/json" onChange={(event) => { void event.currentTarget.files?.[0]?.text().then(setPasted); }} />
    <label htmlFor="script-text">{t.t('orPaste')}</label>
    <textarea id="script-text" value={pasted} onChange={(event) => setPasted(event.currentTarget.value)} placeholder='[{"id":"_meta","name":"…"}, "washerwoman", …]' />
    {error && <p className="error" role="alert">{error}</p>}
    <div className="grid2">
      <button type="button" disabled={busy} onClick={() => { use(null); close(); }}>{t.t('useBuiltin')}</button>
      <button type="button" className="primary" disabled={busy || (!url.trim() && !pasted.trim())} onClick={() => void task(async () => {
        const source = pasted.trim() ? pasted : await text(url.trim());
        finish(parseWithDjinn(source, library), pasted.trim() ? { label: t.t('pastedJson'), url: '' } : { label: url.trim(), url: url.trim() });
      })}>{t.t('importScript')}</button>
    </div>
    <hr />
    <h3>{t.t('library')}</h3>
    <p className="small muted">{t.t('libraryState', { n: library.roles.length, jinxes: Object.keys(library.jinxes).length })}{library.nightsheet ? ` · ${t.t('nightSheet')}` : ''}</p>
    <p className="small muted">{t.t('libraryHelp')}</p>
    <textarea aria-label={t.t('library')} value={libraryText} onChange={(event) => setLibraryText(event.currentTarget.value)} />
    <div className="grid3">
      <button type="button" disabled={busy} onClick={() => void task(async () => { setLibrary(await loadOfficialLibrary()); })}>{t.t('loadOfficialLibrary')}</button>
      <button type="button" disabled={busy || !libraryText.trim()} onClick={() => void task(async () => {
        const found = parseLibrary(libraryText);
        const next = { ...library, source: 'own' as const };
        if (found.kind === 'roles') next.roles = found.data;
        else if (found.kind === 'nightsheet') next.nightsheet = found.data;
        else next.jinxes = found.data;
        saveLibrary(next);
        setLibrary(next);
        setLibraryText('');
      })}>{t.t('importLibrary')}</button>
      <button type="button" disabled={busy || !library.roles.length} onClick={() => { localStorage.removeItem(libraryKey); setLibrary(readLibrary()); }}>{t.t('clearLibrary')}</button>
    </div>
  </Dialog>;
}
