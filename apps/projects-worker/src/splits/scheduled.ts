import type { Env } from "../env.js";
import { sweepBills } from "./bill-sweep.js";
import { sendMonthlySummaries } from "./monthly-summary.js";
import { configurePush } from "./notifications.js";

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
  // AU-4: last month's summary, once per person per month.
  const summaryStarted = Date.now();
  try {
    const result = await sendMonthlySummaries(db, now);
    console.log(JSON.stringify({ job: "summary.run", ...result, ms: Date.now() - summaryStarted }));
  } catch (err) {
    console.error(
      JSON.stringify({ job: "summary.run", failed: true, reason: err instanceof Error ? err.message.slice(0, 300) : String(err), ms: Date.now() - summaryStarted }),
    );
  }
}
