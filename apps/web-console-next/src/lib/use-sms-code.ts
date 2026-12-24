"use client";

import * as React from "react";
import { readSmsCode } from "@/lib/native";

/**
 * MB-28: fill in a texted code by itself in the Android app. Call `start` just
 * before the code is sent, since the text can beat the answer to our own
 * request; a code that comes early waits until `ready`, when there is
 * something to check it against. `stop` once it is no longer wanted.
 */
export function useSmsCode(ready: boolean, onCode: (code: string) => void): { start: () => void; stop: () => void } {
  const [got, setGot] = React.useState<string | null>(null);
  const stopRef = React.useRef<(() => void) | null>(null);
  const onCodeRef = React.useRef(onCode);
  onCodeRef.current = onCode;

  const stop = React.useCallback(() => {
    stopRef.current?.();
    stopRef.current = null;
    setGot(null);
  }, []);

  const start = React.useCallback(() => {
    stop();
    stopRef.current = readSmsCode(setGot);
  }, [stop]);

  React.useEffect(() => () => stopRef.current?.(), []);

  React.useEffect(() => {
    if (!ready || !got) return;
    setGot(null);
    onCodeRef.current(got);
  }, [ready, got]);

  return { start, stop };
}
