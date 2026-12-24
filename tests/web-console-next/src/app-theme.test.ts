import { APP_BACKGROUND, APP_THEME_ATTR, APP_THEME_KEY, APP_THEME_SCRIPT, appBackground, readAppTheme, saveAppTheme } from "@web-console-next/lib/app-theme";

const g = globalThis as unknown as Record<string, unknown>;

describe("the chosen theme", () => {
  let stored: Map<string, string>;
  let attrs: Map<string, string>;
  beforeEach(() => {
    stored = new Map();
    attrs = new Map();
    const localStorage = {
      getItem: (k: string) => stored.get(k) ?? null,
      setItem: (k: string, v: string) => void stored.set(k, v),
      removeItem: (k: string) => void stored.delete(k),
    };
    g.window = { localStorage };
    g.localStorage = localStorage;
    g.document = {
      documentElement: {
        setAttribute: (k: string, v: string) => void attrs.set(k, v),
        removeAttribute: (k: string) => void attrs.delete(k),
      },
    };
  });
  afterEach(() => {
    delete g.window;
    delete g.localStorage;
    delete g.document;
  });

  const runScript = () => new Function(APP_THEME_SCRIPT)();

  it("is on <html> as soon as the first script runs", () => {
    stored.set(APP_THEME_KEY, "dark");
    runScript();
    expect(attrs.get(APP_THEME_ATTR)).toBe("dark");
    expect(readAppTheme()).toBe("dark");
  });

  it("can be Black, kept apart from Gray", () => {
    saveAppTheme("black");
    attrs.clear();
    runScript();
    expect(attrs.get(APP_THEME_ATTR)).toBe("black");
    expect(readAppTheme()).toBe("black");
  });

  it("knows the page colour of every choice", () => {
    expect(appBackground("black", false)).toBe("#000000");
    expect(appBackground("dark", false)).toBe(APP_BACKGROUND.gray);
    expect(appBackground("system", true)).toBe(APP_BACKGROUND.gray);
    expect(appBackground("system", false)).toBe(APP_BACKGROUND.light);
    expect(appBackground("light", true)).toBe(APP_BACKGROUND.light);
  });

  it("is left to the phone when nothing, or nonsense, is saved", () => {
    runScript();
    stored.set(APP_THEME_KEY, "purple");
    runScript();
    expect(attrs.size).toBe(0);
    expect(readAppTheme()).toBe("system");
  });

  it("keeps storage and <html> in step when it changes", () => {
    saveAppTheme("light");
    expect([stored.get(APP_THEME_KEY), attrs.get(APP_THEME_ATTR)]).toEqual(["light", "light"]);
    saveAppTheme("system");
    expect([stored.size, attrs.size]).toEqual([0, 0]);
  });

  it("never throws when storage is blocked", () => {
    delete g.window;
    delete g.localStorage;
    expect(runScript).not.toThrow();
    expect(readAppTheme()).toBe("system");
  });
});
