"use client";

import * as React from "react";

/**
 * The app's live channel (realtime-sync epic). One WebSocket per open app to
 * the person's RealtimeHub: reconnects with backoff, wakes up when the device
 * comes back online or the app comes back into view, and sends a heartbeat so
 * mobile networks don't drop it quietly.
 */
export type RealtimeStatus = "connecting" | "live" | "offline";

export interface RealtimeMessage {
  type: string;
  seq?: number;
  groupId?: string | null;
  id?: string | null;
  by?: string | null;
  at?: string;
}

const HEARTBEAT_MS = 25_000;

function socketUrl(apiBase: string): string {
  const u = new URL("/v1/realtime", apiBase);
  u.protocol = u.protocol === "http:" ? "ws:" : "wss:";
  return u.toString();
}

export function useRealtime(
  apiBase: string,
  token: string | null,
  onMessage: (m: RealtimeMessage) => void,
): RealtimeStatus {
  const [status, setStatus] = React.useState<RealtimeStatus>("connecting");
  const handler = React.useRef(onMessage);
  handler.current = onMessage;

  React.useEffect(() => {
    if (!token || typeof WebSocket === "undefined") return;
    let ws: WebSocket | null = null;
    let attempt = 0;
    let retry: number | undefined;
    let beat: number | undefined;
    let stopped = false;

    const schedule = () => {
      if (stopped) return;
      window.clearTimeout(retry);
      // 1s, 2s, 4s … capped at 30s, with jitter so a deploy doesn't stampede.
      const wait = Math.min(30_000, 1000 * 2 ** attempt) * (0.5 + Math.random() / 2);
      attempt += 1;
      retry = window.setTimeout(connect, wait);
    };

    const connect = () => {
      if (stopped || (ws && ws.readyState <= WebSocket.OPEN)) return;
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        setStatus("offline");
        return;
      }
      setStatus("connecting");
      try {
        ws = new WebSocket(socketUrl(apiBase), ["spliteco", token]);
      } catch {
        schedule();
        return;
      }
      ws.onopen = () => {
        attempt = 0;
        setStatus("live");
        window.clearInterval(beat);
        beat = window.setInterval(() => ws?.readyState === WebSocket.OPEN && ws.send("ping"), HEARTBEAT_MS);
      };
      ws.onmessage = (e) => {
        if (typeof e.data !== "string" || e.data === "pong") return;
        try {
          handler.current(JSON.parse(e.data) as RealtimeMessage);
        } catch {
          /* not ours */
        }
      };
      ws.onclose = () => {
        window.clearInterval(beat);
        ws = null;
        if (stopped) return;
        setStatus(navigator.onLine === false ? "offline" : "connecting");
        schedule();
      };
      ws.onerror = () => ws?.close();
    };

    const wake = () => {
      if (document.visibilityState === "visible" && (!ws || ws.readyState > WebSocket.OPEN)) {
        attempt = 0;
        window.clearTimeout(retry);
        connect();
      }
    };
    const goneOffline = () => setStatus("offline");

    connect();
    window.addEventListener("online", wake);
    window.addEventListener("offline", goneOffline);
    document.addEventListener("visibilitychange", wake);
    return () => {
      stopped = true;
      window.clearTimeout(retry);
      window.clearInterval(beat);
      window.removeEventListener("online", wake);
      window.removeEventListener("offline", goneOffline);
      document.removeEventListener("visibilitychange", wake);
      ws?.close(1000, "bye");
    };
  }, [apiBase, token]);

  return status;
}
