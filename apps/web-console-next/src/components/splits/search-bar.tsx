"use client";

import * as React from "react";
import { ArrowLeft, Search, X } from "lucide-react";
import { deviceLook, type DeviceLook } from "@/lib/device-look";
import { ROUND_BTN } from "./kit";

/**
 * The top of a full-screen search (own-look, OL-23), as the device draws its
 * own: a capsule with a round close button on iPhone, Material's search view on
 * Android (a back arrow, and no box), a capsule with Cancel elsewhere.
 *
 * It stays clear of the status bar: StatusBarFill paints that strip above
 * everything, so whatever touches it is cut off.
 */
export function SearchBar({
  value,
  onChange,
  onClose,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  onClose: () => void;
  placeholder: string;
}): React.ReactElement {
  // It only opens on a tap, so it is never rendered on the server.
  const [look] = React.useState<DeviceLook>(deviceLook);
  const input = React.useRef<HTMLInputElement>(null);
  const android = look === "android";

  const field = (
    <input
      ref={input}
      autoFocus
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
        if (e.key === "Enter") e.currentTarget.blur(); // puts the keyboard away; results are already there
      }}
      placeholder={placeholder}
      aria-label={placeholder}
      enterKeyHint="search"
      autoComplete="off"
      autoCorrect="off"
      autoCapitalize="none"
      spellCheck={false}
      className="h-full min-w-0 flex-1 truncate bg-transparent text-[17px] caret-[var(--sw-fg)] outline-none placeholder:text-[var(--sw-muted)]"
    />
  );
  const clear = value ? (
    <button
      type="button"
      aria-label="Clear"
      onClick={() => {
        onChange("");
        input.current?.focus();
      }}
      className={android ? "sw-round flex h-12 w-12 shrink-0 items-center justify-center rounded-full" : "-mr-3 flex h-11 w-11 shrink-0 items-center justify-center"}
    >
      {android ? (
        <X className="h-6 w-6" />
      ) : (
        <span className="flex h-[18px] w-[18px] items-center justify-center rounded-full bg-[var(--sw-muted)] text-[var(--sw-bg)]">
          <X className="h-3 w-3" strokeWidth={3} />
        </span>
      )}
    </button>
  ) : null;

  if (android) {
    return (
      <div role="search" className="mx-auto w-full max-w-[700px] pt-[env(safe-area-inset-top)]">
        <div className="flex h-16 items-center gap-1 px-1">
          <button type="button" aria-label="Close search" onClick={onClose} className="sw-round flex h-12 w-12 shrink-0 items-center justify-center rounded-full">
            <ArrowLeft className="h-6 w-6" />
          </button>
          {field}
          {clear}
        </div>
      </div>
    );
  }
  return (
    <div role="search" className="mx-auto flex w-full max-w-[700px] items-center gap-2.5 px-4 pb-2.5 pt-[calc(env(safe-area-inset-top)+8px)]">
      <label className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-full bg-[var(--sw-bg-3)] px-3.5">
        <Search className="h-5 w-5 shrink-0 text-[var(--sw-muted)]" />
        {field}
        {clear}
      </label>
      {look === "ios" ? (
        <button type="button" aria-label="Close search" onClick={onClose} className={ROUND_BTN}>
          <X className="h-6 w-6" />
        </button>
      ) : (
        <button type="button" onClick={onClose} className="px-1 text-[17px] font-bold text-[var(--sw-fg)]">
          Cancel
        </button>
      )}
    </div>
  );
}
