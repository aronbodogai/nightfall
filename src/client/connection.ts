// One WebSocket per seat with reconnect, sequence numbers and resend of unacknowledged intents (NFR-REL-3).
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Intent } from '../shared/intents';
import type { ErrorCode, ServerMessage, Session } from '../shared/protocol';
import type { RoomView } from '../shared/views';

type WithoutSequence<T> = T extends { seq: number } ? Omit<T, 'seq'> : never;
export type Input = WithoutSequence<Intent>;
export type ConnectionStatus = 'connecting' | 'connected' | 'replaced' | 'kicked' | 'expired';

export function useRoom(session: Session, onError: (code: ErrorCode) => void) {
  const [view, setView] = useState<RoomView | null>(null);
  const [status, setStatus] = useState<ConnectionStatus>('connecting');
  const [pairing, setPairing] = useState('');
  const [attempt, setAttempt] = useState(0);
  const offset = useRef(0);
  const socket = useRef<WebSocket | null>(null);
  const authenticated = useRef(false);
  const seq = useRef(0);
  const pending = useRef(new Map<number, Intent>());
  const currentView = useRef<RoomView | null>(null);
  const report = useRef(onError);
  report.current = onError;

  useEffect(() => {
    let closed = false;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    let failures = 0;
    const connect = () => {
      const url = new URL(`/api/rooms/${session.code}/socket`, location.href);
      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(url);
      socket.current = ws;
      const ping = () => {
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'ping', sentAt: Date.now() }));
      };
      ws.onopen = () => ws.send(JSON.stringify({ type: 'auth', token: session.token }));
      ws.onmessage = (event: MessageEvent<string>) => {
        // Only the newest socket speaks for this seat: a late message on an older one ("replaced") is ignored.
        if (closed || socket.current !== ws) return;
        const message = JSON.parse(event.data) as ServerMessage;
        if (message.type === 'pong') {
          offset.current = message.serverNow - (message.sentAt + Date.now()) / 2;
        } else if (message.type === 'view') {
          currentView.current = message.view;
          setView(message.view);
          seq.current = Math.max(seq.current, message.lastSeq);
          if (authenticated.current) return;
          authenticated.current = true;
          setStatus('connected');
          failures = 0;
          ping();
          heartbeat = setInterval(ping, 10_000);
          for (const [number, intent] of pending.current) {
            if (number <= message.lastSeq && intent.type !== 'pair_tv') pending.current.delete(number);
            else ws.send(JSON.stringify(intent));
          }
        } else if (message.type === 'ack') {
          pending.current.delete(message.seq);
          if (message.pairing) setPairing(message.pairing);
        } else if (message.type === 'closed') {
          setStatus(message.reason === 'replaced' ? 'replaced' : message.reason === 'kicked' ? 'kicked' : 'expired');
        } else {
          if (message.seq !== undefined) pending.current.delete(message.seq);
          report.current(message.code);
        }
      };
      ws.onclose = ({ code }) => {
        if (socket.current !== ws) return;
        clearInterval(heartbeat);
        authenticated.current = false;
        if (closed) return;
        if (code === 4000) return setStatus('replaced');
        if (code === 4001) return setStatus('kicked');
        if (code === 4004 || (!currentView.current && failures >= 4)) return setStatus('expired');
        setStatus('connecting');
        timeout = setTimeout(connect, Math.min(250 * 2 ** failures++, 2000));
      };
    };
    connect();
    return () => {
      closed = true;
      clearTimeout(timeout);
      clearInterval(heartbeat);
      socket.current?.close();
      socket.current = null;
      authenticated.current = false;
    };
  }, [session, attempt]);

  const send = useCallback((input: Input) => {
    const active = socket.current;
    const message = { ...input, seq: ++seq.current } as Intent;
    pending.current.set(message.seq, message);
    if (active?.readyState === WebSocket.OPEN && authenticated.current) active.send(JSON.stringify(message));
    return true;
  }, []);

  const retry = () => { setStatus('connecting'); setAttempt((value) => value + 1); };
  return { view, status, send, offset, pairing, retry };
}
