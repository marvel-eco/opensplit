import { DurableObject } from "cloudflare:workers";
import type { Env } from "../env.js";

/**
 * One person's live channel (realtime-sync epic).
 *
 * Every open SplitEco app of this person holds one WebSocket here, on the
 * WebSocket Hibernation API: idle channels cost nothing and the "ping"
 * heartbeat is answered by the runtime without waking the object.
 *
 * - RT-1: `hello` with the current sequence number on connect.
 * - RT-2: `publish(event)` numbers an event, keeps it and sends it to every
 *   open socket.
 * - RT-4: the last 200 events are kept; a reconnecting app sends
 *   `{"resume": lastSeq}` and gets what it missed, or `{"type":"reset"}` when
 *   that fell out of the window (it then reloads everything).
 * - RT-5: at most 10 sockets; sockets older than 12h are closed so the app
 *   reconnects (and re-authenticates); `closeAll` ends every socket (account
 *   deleted, signed out everywhere).
 */
export interface RealtimeEvent {
  type: string;
  groupId?: string | null;
  id?: string | null;
  by?: string | null;
}

const MAX_SOCKETS = 10;
const KEEP = 200;
const MAX_AGE_MS = 12 * 60 * 60 * 1000;
const SUBPROTOCOL = "spliteco";

export class RealtimeHub extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
      return new Response("Expected a WebSocket upgrade", { status: 426 });
    }
    const open = this.ctx.getWebSockets();
    for (const old of open.slice(0, Math.max(0, open.length - (MAX_SOCKETS - 1)))) {
      try {
        old.close(4000, "Too many open apps");
      } catch {
        /* already closing */
      }
    }

    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ connectedAt: Date.now() });
    const seq = (await this.ctx.storage.get<number>("seq")) ?? 0;
    server.send(JSON.stringify({ type: "hello", seq }));
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + 60 * 60 * 1000);
    return new Response(null, { status: 101, webSocket: client, headers: { "sec-websocket-protocol": SUBPROTOCOL } });
  }

  /** Number an event, keep it for catch-up, and send it to every open app. */
  async publish(event: RealtimeEvent): Promise<number> {
    const seq = ((await this.ctx.storage.get<number>("seq")) ?? 0) + 1;
    const message = JSON.stringify({ seq, at: new Date().toISOString(), ...event });
    await this.ctx.storage.put({ seq, [`e:${seq}`]: message });
    if (seq > KEEP) await this.ctx.storage.delete(`e:${seq - KEEP}`);
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(message);
      } catch {
        /* closed in between */
      }
    }
    return seq;
  }

  /** End every socket: the app reconnects and must authenticate again. */
  async closeAll(reason = "Signed out"): Promise<void> {
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.close(4401, reason);
      } catch {
        /* already closed */
      }
    }
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== "string" || message.length > 2000) {
      ws.close(1009, "Unsupported message");
      return;
    }
    let body: { resume?: unknown };
    try {
      body = JSON.parse(message) as typeof body;
    } catch {
      return;
    }
    if (typeof body.resume !== "number" || !Number.isInteger(body.resume) || body.resume < 0) return;
    const seq = (await this.ctx.storage.get<number>("seq")) ?? 0;
    const from = body.resume + 1;
    if (from > seq) return; // nothing missed
    if (seq - body.resume > KEEP) {
      ws.send(JSON.stringify({ type: "reset", seq }));
      return;
    }
    const keys = [];
    for (let s = from; s <= seq; s++) keys.push(`e:${s}`);
    const kept = await this.ctx.storage.get<string>(keys);
    if (kept.size !== keys.length) {
      ws.send(JSON.stringify({ type: "reset", seq }));
      return;
    }
    for (const k of keys) ws.send(kept.get(k)!);
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    try {
      ws.close(code, reason);
    } catch {
      /* already closed */
    }
  }

  /** Hourly: close sockets older than 12h so long-lived apps re-authenticate. */
  async alarm(): Promise<void> {
    const now = Date.now();
    const open = this.ctx.getWebSockets();
    for (const ws of open) {
      const at = (ws.deserializeAttachment() as { connectedAt?: number } | null)?.connectedAt ?? 0;
      if (now - at > MAX_AGE_MS) {
        try {
          ws.close(4001, "Refreshing the connection");
        } catch {
          /* already closed */
        }
      }
    }
    if (this.ctx.getWebSockets().length > 0) await this.ctx.storage.setAlarm(now + 60 * 60 * 1000);
  }
}
