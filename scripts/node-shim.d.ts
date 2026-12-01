// The few Node APIs scripts/*.ts use. The repo root carries no @types/node
// (adding it there re-resolves peers across the workspace), so the scripts
// declare just what they touch; everything else is the DOM/ES lib's
// fetch, URL and WebCrypto, which Node 20+ has as globals.

declare const process: {
  env: Record<string, string | undefined>;
  exit(code?: number): never;
  exitCode: number | undefined;
};

declare module "node:fs/promises" {
  export function readFile(path: string): Promise<Uint8Array>;
}
