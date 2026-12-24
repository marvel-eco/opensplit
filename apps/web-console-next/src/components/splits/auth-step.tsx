"use client";

/**
 * The centred, one-question-per-screen layout for signing in, signing up and
 * verifying a phone (epic phone-sign-in, PS-10): the mark, a title, one field,
 * one button. A card in the middle of a desktop window; the whole screen,
 * still centred, on a phone.
 */
import * as React from "react";
import { ChevronDown, ChevronLeft } from "lucide-react";
import { cn } from "@/lib/cn";
import { countryOf, DEFAULT_COUNTRY, flagOf, PHONE_COUNTRIES, splitInternational } from "@/lib/phone-countries";
import { BrandMark } from "./brand-mark";
import { ROUND_BTN } from "./kit";

export const AUTH_INPUT =
  "h-14 w-full rounded-xl border border-[var(--sw-line-strong)] bg-transparent px-4 text-center text-[17px] outline-none placeholder:text-[var(--sw-muted)] focus:border-[var(--sw-accent)] focus:ring-1 focus:ring-[var(--sw-accent)]";
export const AUTH_PRIMARY =
  "flex h-12 w-full items-center justify-center rounded-full bg-[var(--sw-main)] text-[17px] font-bold text-[var(--sw-on-main)] transition-opacity disabled:opacity-40";
export const AUTH_SECONDARY =
  "flex h-12 w-full items-center justify-center gap-3 rounded-full border border-[var(--sw-line-strong)] text-[17px] font-bold disabled:opacity-40";
export const AUTH_LINK = "min-h-11 px-3 text-[15px] font-bold text-[var(--sw-link)] disabled:font-normal disabled:text-[var(--sw-muted)]";

/** The page around a step. Put it inside a full-height, scrolling container. */
export function AuthCard({ onBack, children, footer }: { onBack?: (() => void) | undefined; children: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <div className="flex min-h-full w-full flex-col items-center justify-center px-6 pb-[max(24px,env(safe-area-inset-bottom))] pt-[max(24px,env(safe-area-inset-top))]">
      <div className="relative w-full max-w-[448px] sm:rounded-[28px] sm:border sm:border-[var(--sw-line)] sm:px-10 sm:py-12">
        {onBack && (
          <button type="button" aria-label="Back" onClick={onBack} className={cn(ROUND_BTN, "absolute left-0 top-0 sm:left-5 sm:top-5")}>
            <ChevronLeft className="h-6 w-6" />
          </button>
        )}
        {children}
      </div>
      {footer && <div className="mt-6 w-full max-w-[448px] text-center text-[13px] text-[var(--sw-muted)]">{footer}</div>}
    </div>
  );
}

/** Mark, title and what this step is for. `chip` is who it's about: tap it to change. */
export function AuthHeader({
  title,
  children,
  chip,
  titleId,
}: {
  title: string;
  children?: React.ReactNode;
  chip?: { text: string; label: string; onClick: () => void } | undefined;
  titleId?: string;
}) {
  return (
    <div className="flex flex-col items-center text-center">
      <BrandMark size={56} />
      <h1 id={titleId} className="mt-5 text-[28px] font-bold leading-tight">
        {title}
      </h1>
      {children && <p className="mt-2 max-w-[320px] text-[15px] leading-snug text-[var(--sw-muted)]">{children}</p>}
      {chip && (
        <button
          type="button"
          aria-label={chip.label}
          onClick={chip.onClick}
          className="mt-4 flex h-11 max-w-full items-center gap-1.5 rounded-full border border-[var(--sw-line-strong)] px-4 text-[15px] font-bold"
        >
          <span className="truncate">{chip.text}</span>
          <ChevronDown className="h-4 w-4 shrink-0 text-[var(--sw-muted)]" />
        </button>
      )}
    </div>
  );
}

export function AuthError({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="text-center text-[15px] text-[var(--sw-err-fg)]">
      {children}
    </p>
  );
}

/** Focus on mount where that doesn't throw a keyboard over the screen. */
export function useDesktopFocus<T extends HTMLElement>(): React.RefObject<T | null> {
  const ref = React.useRef<T>(null);
  React.useEffect(() => {
    if (window.matchMedia?.("(pointer: fine)").matches) ref.current?.focus();
  }, []);
  return ref;
}

export interface PhoneDraft {
  iso: string;
  national: string;
}
export const EMPTY_PHONE: PhoneDraft = { iso: DEFAULT_COUNTRY, national: "" };

/** Country code and mobile number in one box. */
export function PhoneField({ value, onChange, disabled }: { value: PhoneDraft; onChange: (v: PhoneDraft) => void; disabled?: boolean }) {
  const ref = useDesktopFocus<HTMLInputElement>();
  const country = countryOf(value.iso);
  return (
    <div className="flex h-14 w-full items-stretch rounded-xl border border-[var(--sw-line-strong)] focus-within:border-[var(--sw-accent)] focus-within:ring-1 focus-within:ring-[var(--sw-accent)]">
      <div className="relative flex shrink-0 items-center gap-1.5 border-r border-[var(--sw-line)] pl-4 pr-3 text-[17px]">
        <span aria-hidden="true">{flagOf(country.iso)}</span>
        <span aria-hidden="true">+{country.dial}</span>
        <ChevronDown aria-hidden="true" className="h-4 w-4 text-[var(--sw-muted)]" />
        <select
          aria-label="Country code"
          value={country.iso}
          disabled={disabled}
          onChange={(e) => onChange({ ...value, iso: e.target.value })}
          className="absolute inset-0 cursor-pointer opacity-0"
        >
          {PHONE_COUNTRIES.map((c) => (
            <option key={c.iso} value={c.iso}>
              {c.name} (+{c.dial})
            </option>
          ))}
        </select>
      </div>
      <input
        ref={ref}
        type="tel"
        inputMode="tel"
        autoComplete="tel"
        aria-label="Mobile number"
        placeholder="Mobile number"
        value={value.national}
        disabled={disabled}
        onChange={(e) => onChange(splitInternational(e.target.value, value.iso) ?? { ...value, national: e.target.value })}
        className="min-w-0 flex-1 rounded-r-xl border-0 bg-transparent px-3 text-center text-[19px] outline-none placeholder:text-[17px] placeholder:text-[var(--sw-muted)]"
      />
    </div>
  );
}

/** The 6-digit code. Hands itself over on the sixth digit, typed or autofilled. */
export const CodeField = React.forwardRef<
  HTMLInputElement,
  { value: string; onChange: (v: string) => void; onComplete: (v: string) => void; label: string; disabled?: boolean }
>(function CodeField({ value, onChange, onComplete, label, disabled }, ref) {
  return (
    <input
      ref={ref}
      autoFocus
      inputMode="numeric"
      autoComplete="one-time-code"
      aria-label={label}
      placeholder="••••••"
      value={value}
      readOnly={disabled}
      onChange={(e) => {
        const v = e.target.value.replace(/\D/g, "").slice(0, 6);
        onChange(v);
        if (v.length === 6 && v !== value) onComplete(v);
      }}
      className={cn(AUTH_INPUT, "h-16 pl-[calc(1rem+0.35em)] text-[28px] font-bold tracking-[0.35em]")}
    />
  );
});

export function Spinner() {
  return <span aria-label="Working" className="h-5 w-5 animate-spin rounded-full border-2 border-current border-t-transparent" />;
}
