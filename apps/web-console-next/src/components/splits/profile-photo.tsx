"use client";

import * as React from "react";
import { Camera } from "lucide-react";
import { PatternAvatar } from "./kit";

/** The signed-in person's photo, or their pattern avatar when there is none. */
export function MyAvatar({ url, seed, size }: { url: string | null | undefined; seed: string; size: number }) {
  if (url) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={url}
        alt=""
        width={size}
        height={size}
        referrerPolicy="no-referrer"
        className="shrink-0 rounded-full object-cover"
        style={{ width: size, height: size }}
      />
    );
  }
  return <PatternAvatar seed={seed} color="#ff7a45" size={size} />;
}

/** Shrinks a picked photo to a 256px square JPEG data URL (well under the 300 KB limit). */
async function toAvatarDataUrl(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, 256, 256);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", 0.85);
}

/** Tap to change: pick from the camera roll, or remove. */
export function ProfilePhotoPicker({
  url,
  seed,
  onSave,
}: {
  url: string | null | undefined;
  seed: string;
  onSave: (avatarUrl: string | null) => Promise<void>;
}) {
  const input = React.useRef<HTMLInputElement>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) return setError("Choose a photo");
    setBusy(true);
    setError(null);
    try {
      await onSave(await toAvatarDataUrl(file));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the photo");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  };

  return (
    <div className="flex flex-col items-center gap-2">
      <button
        type="button"
        onClick={() => input.current?.click()}
        aria-label={url ? "Change profile photo" : "Add a profile photo"}
        className="relative rounded-full"
        disabled={busy}
      >
        <MyAvatar url={url} seed={seed} size={96} />
        <span className="absolute bottom-0 right-0 flex h-8 w-8 items-center justify-center rounded-full border-2 border-[var(--sw-bg)] bg-[var(--sw-teal)] text-white">
          {busy ? (
            <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white border-t-transparent" />
          ) : (
            <Camera className="h-4 w-4" />
          )}
        </span>
      </button>
      <input ref={input} type="file" accept="image/*" className="hidden" onChange={(e) => void pick(e.target.files?.[0])} />
      <div className="flex gap-4 text-[15px] font-bold">
        <button type="button" onClick={() => input.current?.click()} disabled={busy} className="text-[var(--sw-pos)]">
          {url ? "Change photo" : "Add photo"}
        </button>
        {url && (
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await onSave(null);
              } catch (err) {
                setError(err instanceof Error ? err.message : "Could not remove the photo");
              } finally {
                setBusy(false);
              }
            }}
            className="text-[var(--sw-err-fg)]"
          >
            Remove
          </button>
        )}
      </div>
      {error && <p className="text-[13px] text-[var(--sw-err-fg)]">{error}</p>}
    </div>
  );
}
