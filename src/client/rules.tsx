// How to Play: an animated, captioned walkthrough (NFR-UX-8/9) with English narration (NFR-L10N-7) and the
// written rules. It opens once on entering a room and stays reachable from the top bar.
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { captions, ruleKeys, type Language } from '../shared/i18n';
import { Dialog, useT } from './ui';

const audioFiles = import.meta.glob<string>('./narration/*/*.mp3', { eager: true, import: 'default', query: '?url&no-inline' });

// What each scene shows: a small table of phones and tokens that changes as the caption is read.
const SCENES: { art: string[]; tone: string }[] = [
  { art: ['📱', 'ABCD', '📱', '📱'], tone: 'join' },
  { art: ['🂠', '🏠', '🗡️', '😈'], tone: 'deal' },
  { art: ['🌙', '👆', '◯', '✓'], tone: 'night' },
  { art: ['🌙', '✉', '“…”', '🤫'], tone: 'info' },
  { art: ['🌅', '💀', '🗣', '🗣'], tone: 'dawn' },
  { art: ['☝', '✋', '✋', '✋'], tone: 'vote' },
  { art: ['⚖', '4 / 3', '🪓', '💀'], tone: 'block' },
  { art: ['👻', '✋', '🚫', '☝'], tone: 'ghost' },
  { art: ['😈', '⚔', '🏠', '🎭'], tone: 'win' },
];

export function RulesDialog({ language, gate, close }: { language: Language; gate: boolean; close: () => void }) {
  const t = useT();
  return <Dialog title={t.t('howToPlay')} close={gate ? undefined : close} wide>
    <Walkthrough key={language} language={language} />
    <details className="written-rules" open={!gate}>
      <summary>{t.t('writtenRules')}</summary>
      {ruleKeys.map((key) => <p key={key}>{t.rule(key)}</p>)}
    </details>
    <p className="small muted">{t.t('credit')}</p>
    {gate && <button type="button" className="primary block" onClick={close}>{t.t('rulesReady')}</button>}
  </Dialog>;
}

const volumeKey = 'nightfall.rules.volume';
function readVolume() {
  try {
    const value = Number(localStorage.getItem(volumeKey) ?? 100);
    if (Number.isFinite(value) && value >= 0 && value <= 100) return value;
  } catch { /* Playback still works without storage. */ }
  return 100;
}

export function Walkthrough({ language }: { language: Language }) {
  const t = useT();
  const [scene, setScene] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [ended, setEnded] = useState(false);
  const [volume, setVolume] = useState(readVolume);
  const [muted, setMuted] = useState(false);
  const audio = useRef<HTMLAudioElement>(null);
  const playback = useRef(0);
  const timer = useRef<number | undefined>(undefined);
  const deadline = useRef(0);
  const remaining = useRef<number | undefined>(undefined);
  // Narration is recorded in English only; other languages read their own captions (NFR-L10N-7).
  const audioUrl = (index: number) => audioFiles[`./narration/${language}/s${index + 1}.mp3`];
  const firstClip = audioUrl(0);
  const silenced = muted || volume === 0;

  const pause = useCallback(() => {
    playback.current++;
    if (timer.current !== undefined) remaining.current = Math.max(0, deadline.current - performance.now());
    clearTimeout(timer.current);
    timer.current = undefined;
    audio.current?.pause();
    setPlaying(false);
  }, []);

  useEffect(() => {
    if (!audio.current) return;
    audio.current.volume = volume / 100;
    audio.current.muted = muted;
  }, [firstClip, volume, muted]);

  // Closing the dialog stops playback.
  useEffect(() => {
    const sound = audio.current;
    return () => {
      playback.current++;
      clearTimeout(timer.current);
      if (sound) {
        sound.onended = null;
        sound.onerror = null;
        sound.pause();
      }
    };
  }, []);

  function start(index: number, { delay, restart = false }: { delay?: number | undefined; restart?: boolean } = {}) {
    clearTimeout(timer.current);
    timer.current = undefined;
    const run = ++playback.current;
    const caption = captions[index];
    if (!caption) {
      setPlaying(false);
      setEnded(true);
      return;
    }
    setScene(index);
    setPlaying(true);
    setEnded(false);
    const next = () => { if (playback.current === run) start(index + 1); };
    const fallback = () => {
      if (playback.current !== run || timer.current !== undefined) return;
      const duration = delay ?? Math.max(3200, t.caption(caption).length * 65);
      deadline.current = performance.now() + duration;
      timer.current = window.setTimeout(next, duration);
    };
    const sound = audio.current;
    const url = audioUrl(index);
    if (sound && url) {
      sound.onended = next;
      sound.onerror = fallback;
      if (sound.getAttribute('src') !== url) sound.src = url;
      else if (restart || sound.ended || ended) sound.currentTime = 0;
      void sound.play().catch(fallback);
    } else fallback();
  }

  function toggle() {
    if (playing) { pause(); return; }
    const delay = remaining.current;
    remaining.current = undefined;
    start(ended ? 0 : scene, { delay });
  }
  function changeVolume(value: number) {
    setVolume(value);
    setMuted(false);
    try { localStorage.setItem(volumeKey, String(value)); } catch { /* The control still works. */ }
  }

  const current = SCENES[scene] ?? SCENES[0]!;
  const playLabel = t.t(playing ? 'pause' : ended ? 'replay' : 'play');
  const soundLabel = t.t(silenced ? 'unmute' : 'mute');
  return <div className="lesson" lang={language}>
    {firstClip && <audio ref={audio} src={firstClip} preload="auto" />}
    <div className={`lesson-stage scene-${current.tone} ${playing ? 'playing' : ''}`} aria-hidden="true" key={scene}>
      {current.art.map((item, index) => <span key={index} style={{ '--i': index } as CSSProperties}>{item}</span>)}
    </div>
    <p className="rules-caption" aria-live="polite">{t.caption(captions[scene] ?? captions[0]!)}</p>
    <div className="playback-controls">
      <button type="button" className="icon-button playback-button" onClick={toggle}>
        <span aria-hidden="true">{playing ? 'Ⅱ' : ended ? '↻' : '▶'}</span> {playLabel}
      </button>
      {firstClip && <>
        <button type="button" className="icon-button" aria-label={soundLabel} title={soundLabel} onClick={() => { if (volume === 0) changeVolume(100); else setMuted(!muted); }}>
          <span aria-hidden="true">{silenced ? '🔇' : '🔊'}</span>
        </button>
        <input type="range" min="0" max="100" step="1" value={silenced ? 0 : volume} aria-label={t.t('volume')} title={t.t('volume')}
          onChange={(event) => changeVolume(event.currentTarget.valueAsNumber)} />
      </>}
    </div>
    <div className="scene-track" role="group" aria-label={t.t('scenes')}>
      {captions.map((key, index) => <button key={key} type="button" aria-current={index === scene ? 'step' : undefined}
        aria-label={t.t('sceneN', { n: index + 1 })} title={t.t('sceneN', { n: index + 1 })} onClick={() => { remaining.current = undefined; start(index, { restart: true }); }}>{index + 1}</button>)}
    </div>
  </div>;
}
