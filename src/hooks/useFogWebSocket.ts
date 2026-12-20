'use client';

import { useEffect, useState } from 'react';

export interface FogWebSocketMessage {
  readonly type: string;
  readonly corridorId: string;
  readonly message: string;
  readonly visibilityMeters?: number;
  readonly timestampMs: number;
}

export function useFogWebSocket(corridorId: string, overrideWsUrl?: string | null) {
  const [connected, setConnected] = useState(false);
  const [mode, setMode] = useState<'AWS_WSS' | 'LIVE_POLL_SYNC'>('LIVE_POLL_SYNC');
  const [events, setEvents] = useState<FogWebSocketMessage[]>([]);

  useEffect(() => {
    const wsUrl = overrideWsUrl || process.env.NEXT_PUBLIC_FOG_WS_URL;
    if (!wsUrl) {
      setMode('LIVE_POLL_SYNC');
      setConnected(true);
      return;
    }

    let socket: WebSocket | null = null;
    try {
      socket = new WebSocket(`${wsUrl}?corridorId=${encodeURIComponent(corridorId)}`);
      socket.onopen = () => {
        setMode('AWS_WSS');
        setConnected(true);
      };
      socket.onmessage = (evt) => {
        try {
          const parsed = JSON.parse(String(evt.data)) as FogWebSocketMessage;
          setEvents((prev) => [parsed, ...prev].slice(0, 12));
        } catch {
          // ignore malformed non-JSON ping frames
        }
      };
      socket.onclose = () => setConnected(false);
      socket.onerror = () => {
        setMode('LIVE_POLL_SYNC');
        setConnected(true);
      };
    } catch {
      setMode('LIVE_POLL_SYNC');
      setConnected(true);
    }

    return () => {
      socket?.close();
    };
  }, [corridorId, overrideWsUrl]);

  return { connected, mode, events };
}
