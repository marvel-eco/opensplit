import { DurableObject } from "cloudflare:workers";
import type { Env } from "../env.js";

/**
 * One person's live channel (realtime-sync epic, RT-1).
 *
 * Every open SplitEco app of this person holds one WebSocket here. Sockets
 * use the WebSocket Hibernation API, so an idle channel costs nothing; the
 * "ping" heartbeat is answered by the runtime without waking the object.
 * `publish` (RT-2) numbers each event and sends it to every open socket.
 */
export interface RealtimeEvent {
  type: string;
  groupId?: string | null;
  id?: string | null;
  by?: string | null;
  at?: string;
}

const MAX_SOCKETS = 10;
const SUBPROTOCOL = "spliteco";

export class RealtimeHub extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Heartbeats never wake the object.
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
      return new Response("Expected a WebSocket upgrade", { status: 426 });
    }
    // Keep a person's devices bounded: the oldest socket gives way.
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
    const seq = (await this.ctx.storage.get<number>("seq")) ?? 0;
    server.send(JSON.stringify({ type: "hello", seq }));
    return new Response(null, { status: 101, webSocket: client, headers: { "sec-websocket-protocol": SUBPROTOCOL } });
  }

  /** RT-2: number an event and send it to every open app of this person. */
  async publish(event: RealtimeEvent): Promise<number> {
    const seq = ((await this.ctx.storage.get<number>("seq")) ?? 0) + 1;
    await this.ctx.storage.put("seq", seq);
    const message = JSON.stringify({ seq, at: new Date().toISOString(), ...event });
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(message);
      } catch {
        /* closed in between */
      }
    }
    return seq;
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    // RT-4 adds {"resume": seq}. Anything else is ignored.
    if (typeof message === "string" && message.length > 2000) ws.close(1009, "Message too big");
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    try {
      ws.close(code, reason);
    } catch {
      /* already closed */
    }
  }
}
