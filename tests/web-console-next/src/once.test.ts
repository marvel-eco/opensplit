import { once } from "@web-console-next/lib/once";

describe("once: one write per user action", () => {
  it("gives a double tap the same promise and one key", async () => {
    const keys: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const fn = async (k: string) => {
      keys.push(k);
      await gate;
      return "saved";
    };
    const a = once("t1", { x: 1 }, fn);
    const b = once("t1", { x: 1 }, fn);
    expect(b).toBe(a);
    release();
    expect(await a).toBe("saved");
    // Right after success, the same action still answers with that result.
    expect(await once("t1", { x: 1 }, fn)).toBe("saved");
    expect(keys).toHaveLength(1);
  });

  it("retries a failed action with the same key, and treats other payloads as new", async () => {
    const keys: string[] = [];
    await expect(
      once("t2", { y: 1 }, async (k) => {
        keys.push(k);
        throw new Error("network");
      }),
    ).rejects.toThrow("network");
    await once("t2", { y: 1 }, async (k) => {
      keys.push(k);
    });
    await once("t2", { y: 2 }, async (k) => {
      keys.push(k);
    });
    expect(keys[0]).toBe(keys[1]);
    expect(keys[2]).not.toBe(keys[0]);
  });
});
