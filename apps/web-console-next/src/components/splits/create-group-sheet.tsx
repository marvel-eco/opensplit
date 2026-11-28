"use client";

import * as React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { X } from "lucide-react";
import { SwAvatar, SwModal, SW_BTN, SW_BTN_GREY, SW_BTN_ORANGE, SW_INPUT } from "./sw-ui";
import type { CreateSplitGroupRequest, SplitGroupType } from "@saas/contracts/splits";
import { CURRENCIES } from "@/lib/splits-format";
import { cn } from "@/lib/cn";

interface CreateGroupSheetProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (payload: CreateSplitGroupRequest) => Promise<void>;
}

export function CreateGroupSheet({ open, onClose, onSubmit }: CreateGroupSheetProps) {
  const [name, setName] = React.useState("");
  const [type, setType] = React.useState<SplitGroupType>("trip");
  const [defaultCurrency, setDefaultCurrency] = React.useState("USD");
  const [simplifyDebts, setSimplifyDebts] = React.useState(true);
  const [members, setMembers] = React.useState<Array<{ displayName: string; email: string }>>([
    { displayName: "", email: "" },
  ]);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError("Enter a group name");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSubmit({
        name: name.trim(),
        type,
        icon: type,
        defaultCurrency,
        simplifyDebts,
        members: members
          .filter((m) => m.displayName.trim().length > 0)
          .map((m) => ({
            displayName: m.displayName.trim(),
            ...(m.email.trim() ? { email: m.email.trim() } : {}),
          })),
      });
      setName("");
      setMembers([{ displayName: "", email: "" }]);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create group");
    } finally {
      setSaving(false);
    }
  };

  return (
    <SwModal
      open={open}
      onClose={onClose}
      formId="create-group-form"
      title="Start a new group"
      width={460}
      footer={
        <>
          <button type="button" onClick={onClose} className={cn(SW_BTN, SW_BTN_GREY)}>
            Cancel
          </button>
          <button type="submit" form="create-group-form" disabled={saving} className={cn(SW_BTN, SW_BTN_ORANGE, "px-5")}>
            {saving ? "Saving…" : "Save"}
          </button>
        </>
      }
    >
      <form id="create-group-form" onSubmit={handleSubmit} className="px-6 pb-5 pt-5">
        <div className="flex gap-4">
          <div className="flex h-[74px] w-[74px] shrink-0 items-center justify-center rounded-[4px] bg-gradient-to-br from-[#1f8a6d] to-[#15664f] text-[36px] text-white">
            {GROUP_EMOJI[type]}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[12px] font-bold uppercase text-[var(--sw-muted)]">My group shall be called…</p>
            <input
              type="text"
              value={name}
              autoFocus
              onChange={(e) => setName(e.target.value)}
              placeholder="Funkytown"
              className={cn(SW_INPUT, "mt-1 text-[20px]")}
            />
          </div>
        </div>

        <AnimatePresence initial={false}>
          {name.trim().length > 0 && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.25, ease: "easeOut" }}
              className="overflow-hidden"
            >
              <p className="mt-6 border-b border-[var(--sw-line)] pb-1 text-[12px] font-bold uppercase text-[var(--sw-muted)]">
                Group members
              </p>
              <div className="mt-2 flex items-center gap-2 text-[14px]">
                <SwAvatar name="Y" color="#5bc5a7" size={24} />
                <span>
                  <strong>You</strong>
                </span>
              </div>
              {members.map((m, idx) => (
                <div key={idx} className="mt-2 flex items-center gap-2">
                  <SwAvatar name={m.displayName || "?"} color="#ccc" size={24} />
                  <input
                    type="text"
                    value={m.displayName}
                    onChange={(e) =>
                      setMembers((prev) => prev.map((x, i) => (i === idx ? { ...x, displayName: e.target.value } : x)))
                    }
                    placeholder="Name"
                    className="min-w-0 flex-1 rounded-[3px] border border-[var(--sw-line-strong)] px-2 py-1 text-[14px] outline-none focus:border-[var(--sw-teal)]"
                  />
                  <input
                    type="email"
                    value={m.email}
                    onChange={(e) =>
                      setMembers((prev) => prev.map((x, i) => (i === idx ? { ...x, email: e.target.value } : x)))
                    }
                    placeholder="Email address (optional)"
                    className="min-w-0 flex-1 rounded-[3px] border border-[var(--sw-line-strong)] px-2 py-1 text-[14px] outline-none focus:border-[var(--sw-teal)]"
                  />
                  <button
                    type="button"
                    onClick={() => setMembers((prev) => prev.filter((_, i) => i !== idx))}
                    className="text-[var(--sw-line-strong)] hover:text-[var(--sw-err-fg)]"
                    aria-label="Remove"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ))}
              <button
                type="button"
                onClick={() => setMembers((prev) => [...prev, { displayName: "", email: "" }])}
                className="mt-2 text-[14px] text-[var(--sw-link)] hover:underline"
              >
                + Add a person
              </button>

              <p className="mt-6 border-b border-[var(--sw-line)] pb-1 text-[12px] font-bold uppercase text-[var(--sw-muted)]">
                Group type
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {(Object.keys(GROUP_EMOJI) as SplitGroupType[]).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setType(t)}
                    className={cn(
                      "rounded-full border px-3 py-0.5 text-[14px] capitalize",
                      type === t ? "border-[var(--sw-teal)] bg-[var(--sw-teal)] text-white" : "border-[var(--sw-line-strong)] bg-[var(--sw-bg-2)]",
                    )}
                  >
                    {GROUP_EMOJI[t]} {t}
                  </button>
                ))}
              </div>
              <div className="mt-4 flex items-center gap-3 text-[14px]">
                <label className="flex items-center gap-1.5">
                  Currency
                  <select
                    value={defaultCurrency}
                    onChange={(e) => setDefaultCurrency(e.target.value)}
                    className="rounded-[3px] border border-[var(--sw-line-strong)] px-1.5 py-0.5 outline-none"
                  >
                    {CURRENCIES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={simplifyDebts}
                    onChange={(e) => setSimplifyDebts(e.target.checked)}
                    className="h-4 w-4 accent-[var(--sw-teal)]"
                  />
                  Simplify group debts
                </label>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {error && (
          <p className="mt-3 rounded-[3px] border border-[var(--sw-err-line)] bg-[var(--sw-err-bg)] px-3 py-2 text-[14px] text-[var(--sw-err-fg)]">
            {error}
          </p>
        )}
      </form>
    </SwModal>
  );
}

const GROUP_EMOJI: Record<SplitGroupType, string> = { trip: "✈️", home: "🏠", couple: "💛", other: "📋" };
