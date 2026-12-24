/** The one confirmation, and whose alert it looks like (own-look, OL-21). */
import { answerConfirm, askConfirmation, confirmDialog, currentConfirm, onConfirmChange } from "../../../apps/web-console-next/src/lib/confirm";
import { lookOf } from "../../../apps/web-console-next/src/lib/device-look";

const REQUEST = { title: "Log out?", body: "You'll need to sign in again.", action: "Log out" };

describe("confirmDialog", () => {
  it("opens, answers and closes", async () => {
    let changes = 0;
    const stop = onConfirmChange(() => changes++);
    const answer = confirmDialog(REQUEST);
    expect(currentConfirm()).toMatchObject(REQUEST);
    answerConfirm(true);
    expect(await answer).toBe(true);
    expect(currentConfirm()).toBeNull();
    expect(changes).toBe(2);
    stop();
  });

  it("is a no when dismissed, and when another one takes its place", async () => {
    const first = confirmDialog(REQUEST);
    const second = confirmDialog({ ...REQUEST, title: "Delete?" });
    expect(await first).toBe(false);
    expect(currentConfirm()?.title).toBe("Delete?");
    answerConfirm(false);
    expect(await second).toBe(false);
  });

  it("carries the tick box", async () => {
    const answer = askConfirmation({ ...REQUEST, option: { label: "Also delete the receipt", initial: true } });
    answerConfirm(true, true);
    expect(await answer).toEqual({ ok: true, option: true });
  });

  it("answers once", () => {
    expect(() => answerConfirm(true)).not.toThrow();
  });
});

describe("lookOf", () => {
  const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)";
  const ANDROID = "Mozilla/5.0 (Linux; Android 16; Pixel 10)";
  const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)";
  it.each([
    ["ios" as const, ANDROID, 5, "ios"],
    ["android" as const, IPHONE, 5, "android"],
    [null, IPHONE, 5, "ios"],
    [null, ANDROID, 5, "android"],
    [null, MAC, 5, "ios"],
    [null, MAC, 0, "desktop"],
    [null, "Mozilla/5.0 (Windows NT 10.0; Win64; x64)", 10, "desktop"],
  ])("%s / %s / %d touch points → %s", (native, ua, touch, look) => expect(lookOf(native, ua, touch)).toBe(look));
});
