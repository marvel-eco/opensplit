import { focusAtTop } from "@web-console-next/lib/focus-at-top";

describe("focusAtTop: new group opens with the name visible", () => {
  it("scrolls the sheet to the top and focuses without scrolling", () => {
    const calls: Array<FocusOptions | undefined> = [];
    const scroller = { scrollTop: 640 };
    focusAtTop({ focus: (o) => calls.push(o) }, scroller);
    expect(scroller.scrollTop).toBe(0);
    expect(calls).toEqual([{ preventScroll: true }]);
  });

  it("does nothing when the sheet is gone", () => {
    expect(() => focusAtTop(null, null)).not.toThrow();
  });
});
