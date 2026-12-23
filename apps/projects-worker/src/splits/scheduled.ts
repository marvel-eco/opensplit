import type { Env } from "../env.js";
import { sweepBills } from "./bill-sweep.js";
import { configurePush } from "./notifications.js";
import { sendNudges } from "./nudges.js";

/**
 * The projects worker's daily cron (RS-5). One job today: bills. It never
 * throws: a failed run is logged and tried again the next day.
 */
export async function runDaily(env: Env, now: Date = new Date()): Promise<void> {
  const db = env.PLATFORM_DB;
  if (!db) return;
  configurePush(env.VAPID_PRIVATE_KEY, env.PUSH_SUBJECT, env.FCM_SERVICE_ACCOUNT);
  const started = Date.now();
  try {
    const result = await sweepBills(db, env.RECEIPTS, now);
    console.log(JSON.stringify({ job: "bills.sweep", ...result, ms: Date.now() - started }));
  } catch (err) {
    console.error(
      JSON.stringify({ job: "bills.sweep", failed: true, reason: err instanceof Error ? err.message.slice(0, 300) : String(err), ms: Date.now() - started }),
    );
  }
  // AU-3: the weekly settle-up nudge.
  const nudgesStarted = Date.now();
  try {
    const result = await sendNudges(db, now);
    console.log(JSON.stringify({ job: "nudges.run", ...result, ms: Date.now() - nudgesStarted }));
  } catch (err) {
    console.error(
      JSON.stringify({ job: "nudges.run", failed: true, reason: err instanceof Error ? err.message.slice(0, 300) : String(err), ms: Date.now() - nudgesStarted }),
    );
  }
}
