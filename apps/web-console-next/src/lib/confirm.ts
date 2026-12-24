/**
 * One confirmation at a time, asked from anywhere (own-look, OL-21):
 * `await confirmDialog({...})`. `ConfirmHost` draws it, in the device's own
 * alert style. Replaces window.confirm, window.prompt and the "Are you sure?"
 * boxes that used to open inside a page.
 */
export interface ConfirmRequest {
  title: string;
  body: string;
  /** The button that does it: "Log out", "Delete". */
  action: string;
  cancel?: string;
  /** "danger" (the default) for anything removed, left or signed out of. */
  tone?: "danger" | "main";
  /** A word to type before the button works. */
  typed?: string;
  /** A tick box, and what to add under it while it is off. */
  option?: { label: string; whenOff?: string; initial: boolean };
}

export interface ConfirmAnswer {
  ok: boolean;
  /** The tick box, when there was one. */
  option: boolean;
}

export type OpenConfirm = ConfirmRequest & { id: number };

let current: OpenConfirm | null = null;
let resolveCurrent: ((a: ConfirmAnswer) => void) | null = null;
let nextId = 1;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());

export function askConfirmation(request: ConfirmRequest): Promise<ConfirmAnswer> {
  answerConfirm(false);
  return new Promise((resolve) => {
    current = { ...request, id: nextId++ };
    resolveCurrent = resolve;
    changed();
  });
}

export async function confirmDialog(request: ConfirmRequest): Promise<boolean> {
  return (await askConfirmation(request)).ok;
}

/** Close what is open with an answer; nothing open, nothing happens. */
export function answerConfirm(ok: boolean, option = false): void {
  const resolve = resolveCurrent;
  if (!resolve) return;
  current = null;
  resolveCurrent = null;
  changed();
  resolve({ ok, option });
}

export function currentConfirm(): OpenConfirm | null {
  return current;
}

export function onConfirmChange(cb: () => void): () => void {
  listeners.add(cb);
  return () => void listeners.delete(cb);
}
