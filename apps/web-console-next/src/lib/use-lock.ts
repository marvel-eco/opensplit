import * as React from "react";

/**
 * A press-once lock for async buttons. `run(fn)` ignores calls while one is
 * running (a ref, so two taps in the same frame can't both get through), and
 * `busy` drives the disabled / spinner state.
 */
export function useLock(): { busy: boolean; run: <T>(fn: () => Promise<T>) => Promise<T | undefined> } {
  const held = React.useRef(false);
  const [busy, setBusy] = React.useState(false);
  const run = React.useCallback(async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    if (held.current) return undefined;
    held.current = true;
    setBusy(true);
    try {
      return await fn();
    } finally {
      held.current = false;
      setBusy(false);
    }
  }, []);
  return { busy, run };
}
