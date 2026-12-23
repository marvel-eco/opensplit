import type { Env } from "../env.js";
import { sweepBills } from "./bill-sweep.js";
import { configurePush } from "./notifications.js";
import { sendNudges } from "./nudges.js";
import { runRecurring } from "./recurring-run.js";

/**
 * The projects worker's daily cron (RS-5). Its steps run one after another:
 * bills, repeating expenses (AU-2), settle-up nudges (AU-3). Each has its own
 * try/catch and log line, so one failing never stops the next. It never
 * throws: a failed step is logged and tried again the next day.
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

  // AU-2: repeating expenses are added on their day.
  const recurringStarted = Date.now();
  try {
    const result = await runRecurring(db, now, env);
    console.log(JSON.stringify({ job: "recurring.run", ...result, ms: Date.now() - recurringStarted }));
  } catch (err) {
    console.error(
      JSON.stringify({ job: "recurring.run", failed: true, reason: err instanceof Error ? err.message.slice(0, 300) : String(err), ms: Date.now() - recurringStarted }),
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
