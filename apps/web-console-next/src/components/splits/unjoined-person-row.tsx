"use client";

/**
 * One person with no account yet, after a Splitwise import (epic
 * phone-sign-in, PS-9): match them to a friend who has an account, give them a
 * number from your contacts so they join as themselves when they verify it, or
 * share their personal invite link.
 */
import * as React from "react";
import { Contact, Share2, UserCheck } from "lucide-react";
import type { BindSplitPersonPhoneResponse } from "@saas/contracts/splits";
import { canPickContact, pickContact } from "@/lib/native";
import { SwAvatar } from "./sw-ui";
import { cn } from "@/lib/cn";

export interface FriendOption {
  userId: string;
  displayName: string;
}

const CHIP = "flex h-9 items-center gap-1.5 rounded-full px-3 text-[14px] font-bold disabled:opacity-50";

export function UnjoinedPersonRow({
  name,
  userId,
  friends,
  onLinkFriend,
  onBindPhone,
  onShareInvite,
  detail,
  onRemove,
  onPage = false,
}: {
  name: string;
  userId: string;
  /** Friends with an account you could match this person to. */
  friends: FriendOption[];
  onLinkFriend: (friendUserId: string) => Promise<void>;
  onBindPhone: (phone: string) => Promise<BindSplitPersonPhoneResponse>;
  onShareInvite: () => Promise<void>;
  /** A line under the status, such as what they owe. */
  detail?: React.ReactNode;
  onRemove?: (() => void) | undefined;
  /** On the page itself rather than on a grey card: the buttons need their own fill. */
  onPage?: boolean;
}) {
  const chipOff = onPage ? "bg-[var(--sw-bg-2)]" : "bg-[var(--sw-bg)]";
  const [status, setStatus] = React.useState<string>("Not joined yet");
  const [joined, setJoined] = React.useState(false);
  const [mode, setMode] = React.useState<"none" | "friend" | "phone">("none");
  const [phone, setPhone] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [shared, setShared] = React.useState(false);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message || "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const bind = (value: string) =>
    run(async () => {
      const r = await onBindPhone(value);
      setMode("none");
      if (r.status === "joined") {
        setJoined(true);
        setStatus("Joined: they already use SplitEco with that number");
      } else {
        setStatus(`Joins when ${r.phone ?? "that number"} signs up or verifies it`);
      }
    });

  const fromContacts = () =>
    run(async () => {
      const c = await pickContact();
      if (!c) return;
      if (c.phone) {
        setBusy(false);
        await bind(c.phone);
      } else {
        setPhone("");
        setMode("phone");
        setError(`${c.name} has no number saved. Type it here.`);
      }
    });

  return (
    <div className="border-b border-[var(--sw-line)] px-4 py-3 last:border-b-0">
      <div className="flex items-center gap-3">
        <SwAvatar name={name} seed={userId} size={36} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[17px]">{name}</p>
          <p className={cn("truncate text-[13px]", joined ? "text-[var(--sw-pos)]" : "text-[var(--sw-muted)]")}>{status}</p>
          {detail}
        </div>
        {onRemove && !joined && (
          <button type="button" onClick={onRemove} className="text-[15px] text-[var(--sw-err-fg)]">
            Remove
          </button>
        )}
      </div>

      {!joined && (
        <div className="mt-2 flex flex-wrap gap-2 pl-12">
          {friends.length > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setMode(mode === "friend" ? "none" : "friend")}
              className={cn(CHIP, mode === "friend" ? "bg-[var(--sw-main)] text-[var(--sw-on-main)]" : cn(chipOff, "text-[var(--sw-fg)]"))}
            >
              <UserCheck className="h-4 w-4" /> Friend
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => (canPickContact() ? void fromContacts() : setMode(mode === "phone" ? "none" : "phone"))}
            className={cn(CHIP, mode === "phone" ? "bg-[var(--sw-main)] text-[var(--sw-on-main)]" : cn(chipOff, "text-[var(--sw-fg)]"))}
          >
            <Contact className="h-4 w-4" /> Contact
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await onShareInvite();
                setShared(true);
              })
            }
            className={cn(CHIP, chipOff, shared ? "text-[var(--sw-muted)]" : "text-[var(--sw-fg)]")}
          >
            <Share2 className="h-4 w-4" /> {shared ? "Share again" : "Invite link"}
          </button>
        </div>
      )}

      {!joined && mode === "friend" && (
        <div className="mt-2 pl-12">
          <select
            aria-label={`Match ${name} to a friend`}
            defaultValue=""
            disabled={busy}
            onChange={(e) => {
              const id = e.target.value;
              const f = friends.find((x) => x.userId === id);
              if (!f) return;
              void run(async () => {
                await onLinkFriend(id);
                setJoined(true);
                setMode("none");
                setStatus(`Joined as ${f.displayName}`);
              });
            }}
            className="h-11 w-full rounded-xl border border-[var(--sw-line-strong)] bg-transparent px-3 text-[16px]"
          >
            <option value="" disabled>
              Choose a friend
            </option>
            {friends.map((f) => (
              <option key={f.userId} value={f.userId}>
                {f.displayName}
              </option>
            ))}
          </select>
        </div>
      )}

      {!joined && mode === "phone" && (
        <form
          className="mt-2 flex gap-2 pl-12"
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy && phone.trim()) void bind(phone.trim());
          }}
        >
          <input
            autoFocus
            type="tel"
            inputMode="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="Their mobile number"
            className="h-11 min-w-0 flex-1 rounded-xl border border-[var(--sw-line-strong)] bg-transparent px-3 text-[16px]"
          />
          <button type="submit" disabled={busy || !phone.trim()} className={cn(CHIP, "h-11 bg-[var(--sw-main)] text-[var(--sw-on-main)]")}>
            Save
          </button>
        </form>
      )}

      {error && <p className="mt-2 pl-12 text-[13px] text-[var(--sw-err-fg)]">{error}</p>}
    </div>
  );
}
