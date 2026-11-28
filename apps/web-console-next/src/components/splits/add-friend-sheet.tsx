"use client";

import * as React from "react";
import type { SplitGroup } from "@saas/contracts/splits";
import { cn } from "@/lib/cn";
import { SwModal, SW_BTN, SW_BTN_GREY, SW_BTN_TEAL, SW_INPUT } from "./sw-ui";

/** Splitwise "Add friends": add someone directly, optionally into one of your groups too. */
export function AddFriendSheet({
  open,
  groups,
  onClose,
  onAdd,
}: {
  open: boolean;
  groups: SplitGroup[];
  onClose: () => void;
  onAdd: (groupId: string | null, displayName: string, email: string | null) => Promise<void>;
}) {
  const [name, setName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [groupId, setGroupId] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open) return;
    setName("");
    setEmail("");
    setError(null);
    setGroupId("");
  }, [open, groups]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setError("Enter a name");
    setBusy(true);
    try {
      await onAdd(groupId || null, name.trim(), email.trim() || null);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add friend");
    } finally {
      setBusy(false);
    }
  };

  return (
    <SwModal
      open={open}
      onClose={onClose}
      title="Add friends"
      formId="add-friend-form"
      saveLabel="Add"
      width={400}
      footer={
        <>
          <button type="button" onClick={onClose} className={cn(SW_BTN, SW_BTN_GREY)}>
            Cancel
          </button>
          <button type="submit" form="add-friend-form" disabled={busy} className={cn(SW_BTN, SW_BTN_TEAL)}>
            Add friend
          </button>
        </>
      }
    >
        <form id="add-friend-form" onSubmit={submit} className="space-y-4 px-6 py-5 text-[14px]">
          <div>
            <p className="text-[12px] font-bold uppercase text-[var(--sw-muted)]">Name</p>
            <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Their name" className={cn(SW_INPUT, "text-[20px]")} />
          </div>
          <div>
            <p className="text-[12px] font-bold uppercase text-[var(--sw-muted)]">Email (optional)</p>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" className={cn(SW_INPUT, "text-[16px]")} />
          </div>
          <label className="flex items-center gap-2">
            Also add to
            <select
              value={groupId}
              onChange={(e) => setGroupId(e.target.value)}
              className="flex-1 rounded-[3px] border border-[var(--sw-line-strong)] px-2 py-1 outline-none focus:border-[var(--sw-teal)]"
            >
              <option value="">No group, just a friend</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </label>
          {error && <p className="text-[14px] text-[var(--sw-err-fg)]">{error}</p>}
        </form>
    </SwModal>
  );
}
