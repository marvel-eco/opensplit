"use client";

import * as React from "react";
import type { SplitGroup, SplitGroupType, UpdateSplitGroupRequest } from "@saas/contracts/splits";
import { CURRENCIES } from "@/lib/splits-format";
import { cn } from "@/lib/cn";
import { SwModal, SW_BTN, SW_BTN_GREY, SW_BTN_ORANGE, SW_BTN_TEAL, SW_INPUT } from "./sw-ui";

const TYPES: Array<[SplitGroupType, string]> = [
  ["trip", "✈️"],
  ["home", "🏠"],
  ["couple", "💛"],
  ["other", "📋"],
];

/** Splitwise "Group settings": rename, type, currency, simplify debts, delete. */
export function GroupSettingsSheet({
  group,
  onClose,
  onSave,
  onDelete,
  onLeave,
  onClaim,
}: {
  group: SplitGroup | null;
  onClose: () => void;
  onSave: (groupId: string, body: UpdateSplitGroupRequest) => Promise<void>;
  onDelete: (groupId: string) => Promise<void>;
  onLeave: (groupId: string) => Promise<void>;
  /** "That's me": take over a placeholder person in this group. */
  onClaim: (groupId: string, placeholderUserId: string, name: string) => Promise<void>;
}) {
  const [name, setName] = React.useState("");
  const [type, setType] = React.useState<SplitGroupType>("other");
  const [currency, setCurrency] = React.useState("USD");
  const [simplify, setSimplify] = React.useState(true);
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!group) return;
    setName(group.name);
    setType(group.type);
    setCurrency(group.defaultCurrency);
    setSimplify(group.simplifyDebts);
    setConfirmDelete(false);
    setError(null);
  }, [group]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!group || !name.trim()) return setError("Enter a group name");
    setBusy(true);
    try {
      await onSave(group.id, { name: name.trim(), type, icon: type, defaultCurrency: currency, simplifyDebts: simplify });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save");
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!group) return;
    setBusy(true);
    try {
      await onDelete(group.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete");
    } finally {
      setBusy(false);
    }
  };

  return (
    <SwModal
      open={!!group}
      onClose={onClose}
      title="Group settings"
      formId="group-settings-form"
      width={420}
      footer={
        <>
          <button type="button" onClick={onClose} className={cn(SW_BTN, SW_BTN_GREY)}>
            Cancel
          </button>
          <button type="submit" form="group-settings-form" disabled={busy} className={cn(SW_BTN, SW_BTN_TEAL)}>
            Save
          </button>
        </>
      }
    >
      <form id="group-settings-form" onSubmit={submit} className="space-y-5 px-6 py-5 text-[14px]">
        <div>
          <p className="text-[12px] font-bold uppercase text-[var(--sw-muted)]">Group name</p>
          <input value={name} onChange={(e) => setName(e.target.value)} className={cn(SW_INPUT, "text-[20px]")} />
        </div>
        <div>
          <p className="mb-1.5 text-[12px] font-bold uppercase text-[var(--sw-muted)]">Group type</p>
          <div className="flex flex-wrap gap-1.5">
            {TYPES.map(([t, emoji]) => (
              <button
                key={t}
                type="button"
                onClick={() => setType(t)}
                className={cn(
                  "rounded-full border px-3 py-0.5 text-[14px] capitalize",
                  type === t ? "border-[var(--sw-teal)] bg-[var(--sw-teal)] text-white" : "border-[var(--sw-line-strong)] bg-[var(--sw-bg-2)]",
                )}
              >
                {emoji} {t}
              </button>
            ))}
          </div>
        </div>
        <label className="flex items-center gap-2">
          Default currency
          <select
            value={currency}
            onChange={(e) => setCurrency(e.target.value)}
            className="rounded-[3px] border border-[var(--sw-line-strong)] px-1.5 py-0.5 outline-none"
          >
            {CURRENCIES.map((c) => (
              <option key={c.code} value={c.code}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <div>
          <p className="mb-1 text-[12px] font-bold uppercase text-[var(--sw-muted)]">Advanced settings</p>
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              checked={simplify}
              onChange={(e) => setSimplify(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[var(--sw-teal)]"
            />
            <span>
              <strong>Simplify group debts</strong>
              <br />
              <span className="text-[12px] text-[var(--sw-muted)]">
                Automatically combines debts to reduce the total number of repayments between group members.
              </span>
            </span>
          </label>
        </div>
        {(() => {
          const placeholders = (group?.members ?? []).filter((m) => m.userId.startsWith("frn_"));
          if (placeholders.length === 0) return null;
          return (
            <div>
              <p className="mb-1 text-[12px] font-bold uppercase text-[var(--sw-muted)]">Are you one of these people?</p>
              <p className="mb-2 text-[12px] text-[var(--sw-muted)]">
                They were added by name and have no account. Claiming one moves their expenses and payments to you.
              </p>
              <ul className="space-y-1">
                {placeholders.map((m) => (
                  <li key={m.userId} className="flex items-center justify-between gap-2">
                    <span className="truncate">{m.displayName}</span>
                    <button
                      type="button"
                      onClick={async () => {
                        if (!group) return;
                        onClose();
                        await onClaim(group.id, m.userId, m.displayName);
                      }}
                      className="text-[14px] text-[var(--sw-link)] hover:underline"
                    >
                      That&rsquo;s me
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          );
        })()}
        <div className="border-t border-[var(--sw-line)] pt-4">
          {confirmDelete ? (
            <div className="space-y-2 rounded-[3px] border border-[var(--sw-err-line)] bg-[var(--sw-err-bg)] p-3 text-[var(--sw-err-fg)]">
              <p>Delete &ldquo;{group?.name}&rdquo;? Its expenses will no longer show in your balances.</p>
              <div className="flex gap-1.5">
                <button type="button" onClick={remove} disabled={busy} className={cn(SW_BTN, SW_BTN_ORANGE)}>
                  Yes, delete group
                </button>
                <button type="button" onClick={() => setConfirmDelete(false)} className={cn(SW_BTN, SW_BTN_GREY)}>
                  Keep it
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-start gap-2">
              <button
                type="button"
                onClick={async () => {
                  if (!group) return;
                  onClose();
                  await onLeave(group.id);
                }}
                className="text-[14px] text-[var(--sw-err-fg)] hover:underline"
              >
                Leave this group
              </button>
              <button type="button" onClick={() => setConfirmDelete(true)} className="text-[14px] text-[var(--sw-err-fg)] hover:underline">
                Delete this group
              </button>
            </div>
          )}
        </div>
        {error && <p className="text-[14px] text-[var(--sw-err-fg)]">{error}</p>}
      </form>
    </SwModal>
  );
}
