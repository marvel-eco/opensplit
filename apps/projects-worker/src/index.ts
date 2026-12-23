import type { Env } from "./env.js";
import { route } from "./router.js";
import { runDaily } from "./splits/scheduled.js";
export { RealtimeHub } from "./realtime/hub.js";

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    return route(request, env, ctx);
  },
  // RS-5: the daily cron (wrangler.template.jsonc, "triggers").
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(runDaily(env));
  },
} satisfies ExportedHandler<Env>;

// perf(db): reverted to per-request DB client (task 0134 connection reuse rolled back).
