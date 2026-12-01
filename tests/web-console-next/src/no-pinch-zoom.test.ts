import { isPinch } from "@web-console-next/lib/no-pinch-zoom";

describe("isPinch: only two-finger moves are blocked", () => {
  it("lets one-finger scrolling through", () => {
    expect(isPinch({ touches: { length: 1 } })).toBe(false);
  });
  it("blocks a two-finger pinch", () => {
    expect(isPinch({ touches: { length: 2 } })).toBe(true);
  });
});
