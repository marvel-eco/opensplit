/**
 * lib/install-app.ts: the phone apps (epic mobile-apps) already are the app,
 * so "Install SplitEco" (the Home banner and the Account row) must not show there.
 */
import { isStandalone } from "@/lib/install-app";

const g = globalThis as unknown as Record<string, unknown>;

function setWindow(opts: { native?: boolean; standalone?: boolean }) {
  g.window = {
    matchMedia: () => ({ matches: opts.standalone === true }),
    ...(opts.native ? { Capacitor: { isNativePlatform: () => true, getPlatform: () => "ios", Plugins: {} } } : {}),
  };
  Object.defineProperty(g, "navigator", { value: { userAgent: "test" }, configurable: true });
}

afterEach(() => {
  delete g.window;
});

describe("isStandalone", () => {
  it("is false in a plain browser tab, so the install offers show", () => {
    setWindow({});
    expect(isStandalone()).toBe(false);
  });

  it("is true when installed to the Home Screen", () => {
    setWindow({ standalone: true });
    expect(isStandalone()).toBe(true);
  });

  it("is true inside the iOS/Android app, so the install offers stay hidden", () => {
    setWindow({ native: true });
    expect(isStandalone()).toBe(true);
  });
});
