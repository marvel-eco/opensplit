import { STARTUP_IMAGES } from "@web-console-next/lib/startup-images";

describe("iPhone launch images", () => {
  it("have names that are served as they are, without a redirect to an escaped one", () => {
    for (const { url } of STARTUP_IMAGES) expect(url).toMatch(/^\/splash\/[a-z0-9-]+\.png$/);
  });

  it("are one light and one dark for every screen, each with its own name", () => {
    expect(new Set(STARTUP_IMAGES.map((i) => i.url)).size).toBe(STARTUP_IMAGES.length);
    expect(new Set(STARTUP_IMAGES.map((i) => i.media)).size).toBe(STARTUP_IMAGES.length);
    const count = (scheme: string) => STARTUP_IMAGES.filter((i) => i.media.includes(`prefers-color-scheme: ${scheme}`)).length;
    expect(count("light")).toBe(count("dark"));
  });
});
