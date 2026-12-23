import { createBackStack, depthOf, type BackHost } from "@web-console-next/lib/back-stack";

/**
 * A browser's session history, enough of it: entries with state, a cursor,
 * pushState cutting off anything ahead, and go() landing later (as a real
 * traversal does) and then firing popstate.
 */
class FakeHistory implements BackHost {
  entries: unknown[] = [{ page: true }];
  at = 0;
  notified: number[] = [];
  private listener: ((state: unknown) => void) | null = null;
  private queue: Array<() => void> = [];

  state() {
    return this.entries[this.at];
  }
  push(state: unknown) {
    this.entries = [...this.entries.slice(0, this.at + 1), state];
    this.at += 1;
  }
  go(delta: number) {
    this.queue.push(() => {
      const next = this.at + delta;
      if (next < 0 || next >= this.entries.length) return; // nowhere to go: no popstate
      this.at = next;
      this.listener?.(this.entries[this.at]);
    });
  }
  onPop(listener: (state: unknown) => void) {
    this.listener = listener;
  }
  defer(fn: () => void) {
    this.queue.push(fn);
  }
  notify(count: number) {
    this.notified.push(count);
  }
  /** Let deferred work and traversals land. */
  settle() {
    while (this.queue.length > 0) this.queue.shift()!();
  }
  /** The person presses Back (or Forward). */
  press(delta = -1) {
    this.go(delta);
    this.settle();
  }
}

function setup() {
  const h = new FakeHistory();
  const stack = createBackStack(h);
  const closed: string[] = [];
  const open = (name: string) => stack.open(() => closed.push(name));
  return { h, stack, closed, open };
}

describe("Back closes what is on top", () => {
  it("gives each open layer one history entry and closes the top one on Back", () => {
    const { h, stack, closed, open } = setup();
    open("tab");
    open("sheet");
    expect(h.at).toBe(2);
    expect(depthOf(h.state())).toBe(2);

    h.press();
    expect(closed).toEqual(["sheet"]);
    expect(stack.size()).toBe(1);
    h.press();
    expect(closed).toEqual(["sheet", "tab"]);
    expect(stack.size()).toBe(0);
    expect(h.at).toBe(0); // on the page's own entry: the next Back leaves the app
  });

  it("keeps what the page already had in its history state", () => {
    const { h, open } = setup();
    open("sheet");
    expect(h.state()).toEqual({ page: true, swBack: 1 });
  });

  it("gives the step back when a layer closes by itself, so Back has no dead step", () => {
    const { h, stack, closed, open } = setup();
    const release = open("sheet");
    release(); // its own ✕, or Save
    h.settle();
    expect(stack.size()).toBe(0);
    expect(h.at).toBe(0);
    expect(closed).toEqual([]); // it was not Back that closed it
    release(); // twice is harmless
    h.settle();
    expect(h.at).toBe(0);
  });

  it("does nothing when a layer Back already took is released afterwards", () => {
    const { h, closed, open } = setup();
    const release = open("sheet");
    h.press();
    expect(closed).toEqual(["sheet"]);
    release(); // React notices it closed
    h.settle();
    expect(h.at).toBe(0);
  });

  it("handles a layer underneath closing first", () => {
    const { h, stack, closed, open } = setup();
    const lower = open("page");
    open("sheet");
    lower();
    h.settle();
    expect(stack.size()).toBe(1);
    expect(h.at).toBe(1);
    h.press();
    expect(closed).toEqual(["sheet"]);
    expect(h.at).toBe(0);
  });

  it("removes several entries in one move when layers close together", () => {
    const { h, stack, open } = setup();
    const a = open("tab");
    const b = open("page");
    const c = open("sheet");
    let moves = 0;
    const go = h.go.bind(h);
    h.go = (d) => {
      moves += 1;
      go(d);
    };
    c();
    b();
    a();
    h.settle();
    expect(moves).toBe(1);
    expect(stack.size()).toBe(0);
    expect(h.at).toBe(0);
  });

  it("copes with one layer closing as another opens in the same moment", () => {
    const { h, stack, closed, open } = setup();
    const sheet = open("sheet");
    sheet();
    open("page"); // before the deferred move has run
    h.settle();
    expect(stack.size()).toBe(1);
    expect(h.at).toBe(1);
    h.press();
    expect(closed).toEqual(["page"]);
    expect(h.at).toBe(0);
  });

  it("steps straight back out of Forward: a closed sheet can't be reopened from here", () => {
    const { h, stack, closed, open } = setup();
    open("sheet");
    h.press(-1);
    expect(closed).toEqual(["sheet"]);
    h.press(+1); // the browser's Forward button
    expect(stack.size()).toBe(0);
    expect(h.at).toBe(0);
    expect(closed).toEqual(["sheet"]);
  });

  it("rewinds the entries a reload left behind", () => {
    const h = new FakeHistory();
    // Before the reload two sheets were open; the page came back on the top entry.
    h.entries = [{ page: true }, { page: true, swBack: 1 }, { page: true, swBack: 2 }];
    h.at = 2;
    const stack = createBackStack(h);
    stack.start();
    h.settle();
    expect(h.at).toBe(0);
    expect(stack.size()).toBe(0);
  });

  it("a closer that throws does not leave the layers under it open", () => {
    const { h, stack, closed } = setup();
    stack.open(() => closed.push("page"));
    stack.open(() => {
      throw new Error("boom");
    });
    h.press(-2);
    expect(closed).toEqual(["page"]);
    expect(stack.size()).toBe(0);
  });

  it("tells the phone shell how many layers Back should close", () => {
    const { h, open } = setup();
    const release = open("page");
    open("sheet");
    h.press();
    release();
    h.settle();
    expect(h.notified[0]).toBe(0); // on start
    expect(h.notified).toContain(2);
    expect(h.notified[h.notified.length - 1]).toBe(0);
  });

  it("reads a depth only from a whole positive number", () => {
    expect(depthOf(null)).toBe(0);
    expect(depthOf({})).toBe(0);
    expect(depthOf({ swBack: "2" })).toBe(0);
    expect(depthOf({ swBack: -1 })).toBe(0);
    expect(depthOf({ swBack: 3 })).toBe(3);
  });
});
