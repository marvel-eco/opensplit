"use client";

import * as React from "react";
import { BrandMark } from "./brand-mark";

/**
 * The one opening picture (OL-11): the mark at the exact centre of the screen,
 * the name and the tagline under it. The iPhone's launch image, `LaunchScreen`
 * and `Splash` follow each other when the app opens, so all three put the mark
 * in the same place at the same size (96px); change one and change them all
 * (`lib/startup-images.ts`). The parent fills the screen.
 */
export function SplashPicture({ beat = false }: { beat?: boolean }) {
  return (
    <>
      <div className="absolute left-1/2 top-1/2 -ml-12 -mt-12 h-24 w-24 [&>svg]:block">
        <BrandMark size={96} beat={beat} />
      </div>
      <div className="absolute inset-x-0 top-[calc(50%+68px)] text-center">
        <p className="text-[20px] font-bold">SplitEco</p>
        <p className="mt-1 text-[15px] text-[var(--sw-muted)]">Split fairly. Settle simply.</p>
      </div>
    </>
  );
}
