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
const SEQ_KEY = "spliteco.rtSeq";

/** The last event this app has seen, so a reconnect asks only for what it missed (RT-4). */
function readSeq(): number | null {
  try {
    const v = window.sessionStorage.getItem(SEQ_KEY);
    return v === null ? null : Number(v);
  } catch {
    return null;
  }
}
function writeSeq(seq: number): void {
  try {
    window.sessionStorage.setItem(SEQ_KEY, String(seq));
  } catch {
    /* memory only */
  }
}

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
    let lastSeq = readSeq();
    const seen = (seq: number) => {
      if (lastSeq === null || seq > lastSeq) {
        lastSeq = seq;
        writeSeq(seq);
      }
    };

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
        let m: RealtimeMessage;
        try {
          m = JSON.parse(e.data) as RealtimeMessage;
        } catch {
          return;
        }
        if (m.type === "hello") {
          // Missed something while away? Ask for it; first connect just starts here.
          if (lastSeq !== null && typeof m.seq === "number" && m.seq > lastSeq) ws?.send(JSON.stringify({ resume: lastSeq }));
          else if (typeof m.seq === "number" && (lastSeq === null || m.seq < lastSeq)) {
            lastSeq = m.seq;
            writeSeq(m.seq);
          }
          return;
        }
        if (m.type === "reset" && typeof m.seq === "number") {
          lastSeq = m.seq;
          writeSeq(m.seq);
        } else if (typeof m.seq === "number") {
          if (lastSeq !== null && m.seq <= lastSeq) return; // already handled
          seen(m.seq);
        }
        handler.current(m);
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
