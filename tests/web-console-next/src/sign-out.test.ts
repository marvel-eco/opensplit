/** lib/sign-out.ts (epic mobile-apps, MB-29): signing out never hangs on the server. */
import { settleWithin } from "@/lib/sign-out";

const never = () => new Promise<void>(() => undefined);

describe("signing out", () => {
  it("goes on at once when the server answers", async () => {
    const at = Date.now();
    await settleWithin([async () => 1, async () => 2], 2000);
    expect(Date.now() - at).toBeLessThan(500);
  });

  it("goes on after the limit when the server never answers", async () => {
    const at = Date.now();
    await settleWithin([never, async () => 1], 60);
    expect(Date.now() - at).toBeGreaterThanOrEqual(50);
    expect(Date.now() - at).toBeLessThan(1000);
  });

  it("starts every call, and goes on when some fail", async () => {
    const seen: string[] = [];
    await settleWithin([
      () => {
        seen.push("a");
        throw new Error("no");
      },
      async () => {
        seen.push("b");
        throw new Error("offline");
      },
      async () => void seen.push("c"),
    ]);
    expect(seen).toEqual(["a", "b", "c"]);
  });
});
