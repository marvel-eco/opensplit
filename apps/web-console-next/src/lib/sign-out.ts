/**
 * MB-29: signing out must not wait on the server for long. The calls that end
 * the session and stop this phone's notifications get a moment to finish, then
 * the page leaves whether they answered or not.
 */
export const SIGN_OUT_WAIT_MS = 2500;

export async function settleWithin(work: ReadonlyArray<() => Promise<unknown>>, ms: number = SIGN_OUT_WAIT_MS): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, ms);
  });
  const all = Promise.allSettled(work.map(async (run) => run()));
  await Promise.race([all, late]);
  clearTimeout(timer);
}
