/**
 * What an iPhone shows while an app added to its home screen starts (OL-11):
 * the mark at the exact centre, the size `SplashPicture` draws it, so the
 * launch screen takes over without anything moving. iOS wants one picture per
 * screen size, at its full pixel size, in light and in dark. The PNGs in
 * `public/splash/` are `apps/mobile/assets/mark.svg` on `--sw-bg`.
 *
 * Plain names only: Cloudflare answers a file with "@" in its name with a
 * redirect to "%40", and iOS may not follow one here (OL-17).
 */
const IPHONES: ReadonlyArray<readonly [width: number, height: number, scale: number]> = [
  [320, 568, 2],
  [375, 667, 2],
  [414, 736, 3],
  [375, 812, 3],
  [414, 896, 2],
  [414, 896, 3],
  [390, 844, 3],
  [428, 926, 3],
  [393, 852, 3],
  [430, 932, 3],
  [402, 874, 3],
  [440, 956, 3],
  [420, 912, 3],
];

export const STARTUP_IMAGES = IPHONES.flatMap(([width, height, scale]) =>
  (["light", "dark"] as const).map((scheme) => ({
    url: `/splash/iphone-${width}x${height}-${scale}x-${scheme}.png`,
    media: `(prefers-color-scheme: ${scheme}) and (device-width: ${width}px) and (device-height: ${height}px) and (-webkit-device-pixel-ratio: ${scale}) and (orientation: portrait)`,
  })),
);
