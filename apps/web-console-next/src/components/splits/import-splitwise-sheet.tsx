"use client";

import { GroupTypeArt } from "./group-type-art";
import * as React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, Check, ChevronDown, ChevronLeft, FileSpreadsheet, RefreshCw, Upload, UserPlus, UserRound, Users } from "lucide-react";
import type {
  BindSplitPersonPhoneResponse,
  SplitGroupType,
  SplitwiseImportMapping,
  SplitwiseImportPreview,
  SplitwiseImportResult,
} from "@saas/contracts/splits";
import { formatCents } from "@/lib/splits-format";
import { cn } from "@/lib/cn";
import { SwAvatar } from "./sw-ui";
import { ROUND_BTN } from "./kit";
import { UnjoinedPersonRow } from "./unjoined-person-row";

interface Person {
  userId: string;
  displayName: string;
  avatarColor: string;
}

/** Human message from an API error: the first field message beats "Validation failed". */
export function apiMessage(err: unknown, fallback: string): string {
  const details = (err as { details?: { fields?: Record<string, string[]> } } | null)?.details;
  const first = details?.fields ? Object.values(details.fields).flat()[0] : undefined;
  if (first) return first;
  return err instanceof Error && err.message ? err.message : fallback;
}

const TYPES: Array<{ id: SplitGroupType; label: string }> = [
  { id: "trip", label: "Trip" },
  { id: "home", label: "Home" },
  { id: "couple", label: "Couple" },
  { id: "other", label: "Other" },
];

const EASE = [0.2, 0.8, 0.2, 1] as const;
const LABEL = "px-1 pb-2 pt-6 text-[13px] font-bold uppercase tracking-wide text-[var(--sw-muted)]";
const CARD = "overflow-hidden rounded-2xl bg-[var(--sw-bg-2)]";
const PALETTE = ["#2f7d4f", "#c0506e", "#a855f7", "#3b82f6", "#f59e0b", "#ec4899", "#14b8a6", "#64748b"];

const colorFor = (name: string) => PALETTE[[...name].reduce((s, c) => s + c.charCodeAt(0), 0) % PALETTE.length]!;

/**
 * Import a group from Splitwise's "Export as spreadsheet" CSV, as a full page:
 * pick the file → check what's in it → say who is who → import.
 */
export function ImportSplitwiseSheet({
  open,
  onClose,
  actorName,
  people,
  onPreview,
  onImport,
  onDone,
  onInvitePerson,
  onLinkFriend,
  onBindPhone,
}: {
  open: boolean;
  onClose: () => void;
  actorName: string;
  /** Existing friends / group members you can map a column to (not you). */
  people: Person[];
  onPreview: (csv: string) => Promise<SplitwiseImportPreview>;
  onImport: (args: {
    csv: string;
    groupName: string;
    groupType: SplitGroupType;
    mapping: Record<string, SplitwiseImportMapping>;
  }) => Promise<SplitwiseImportResult>;
  onDone: (result: SplitwiseImportResult) => void;
  /** Share the personal invite for someone brought in by name. */
  onInvitePerson: (groupId: string, userId: string, name: string) => Promise<void>;
  /** PS-9: a friend with an account becomes this person. */
  onLinkFriend: (groupId: string, personId: string, friendUserId: string) => Promise<void>;
  /** PS-9: whoever verifies this number becomes this person. */
  onBindPhone: (groupId: string, personId: string, phone: string) => Promise<BindSplitPersonPhoneResponse>;
}) {
  const [csv, setCsv] = React.useState("");
  const [fileName, setFileName] = React.useState("");
  const [preview, setPreview] = React.useState<SplitwiseImportPreview | null>(null);
  const [groupName, setGroupName] = React.useState("");
  const [groupType, setGroupType] = React.useState<SplitGroupType>("other");
  const [choice, setChoice] = React.useState<Record<string, string>>({}); // "me" | "new" | userId
  const [emails, setEmails] = React.useState<Record<string, string>>({});
  const [busy, setBusy] = React.useState(false);
  const [dragging, setDragging] = React.useState(false);
  const [showSkipped, setShowSkipped] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [done, setDone] = React.useState<SplitwiseImportResult | null>(null);

  React.useEffect(() => {
    if (!open) return;
    setCsv("");
    setFileName("");
    setPreview(null);
    setGroupName("");
    setGroupType("other");
    setChoice({});
    setEmails({});
    setShowSkipped(false);
    setError(null);
    setDone(null);
  }, [open]);

  const readFile = async (file: File) => {
    setError(null);
    if (file.size > 5 * 1024 * 1024) return setError("That file is larger than 5 MB.");
    const text = await file.text();
    setBusy(true);
    try {
      const p = await onPreview(text);
      setCsv(text);
      setFileName(file.name);
      setPreview(p);
      setGroupName(file.name.replace(/\.csv$/i, "").replace(/[_-]+/g, " ").replace(/\s*\d{4}\s+\d{2}\s+\d{2}.*$/, "").trim() || "Imported group");
      // Suggest: a column named like you → me; a known name → that person; else new.
      const norm = (s: string) => s.trim().toLowerCase();
      const guesses: Record<string, string> = {};
      let meTaken = false;
      for (const name of p.members) {
        const match = people.find((x) => norm(x.displayName) === norm(name));
        if (!meTaken && norm(name).split(" ")[0] === norm(actorName).split(" ")[0]) {
          guesses[name] = "me";
          meTaken = true;
        } else guesses[name] = match ? match.userId : "new";
      }
      setChoice(guesses);
    } catch (err) {
      setError(apiMessage(err, "Could not read that file."));
    } finally {
      setBusy(false);
    }
  };

  const meCount = Object.values(choice).filter((c) => c === "me").length;
  const taken = Object.values(choice).filter((c) => c !== "new" && c !== "me");
  const duplicate = new Set(taken).size !== taken.length;
  const problem = meCount > 1 ? "Only one person can be you." : duplicate ? "Two people are matched to the same person." : null;

  /** Picking "me" for one person clears it from whoever had it. */
  const pick = (name: string, value: string) =>
    setChoice((prev) => {
      const next = { ...prev, [name]: value };
      if (value === "me") for (const k of Object.keys(next)) if (k !== name && next[k] === "me") next[k] = "new";
      return next;
    });

  const submit = async () => {
    if (!preview || problem) return;
    setBusy(true);
    setError(null);
    try {
      const mapping: Record<string, SplitwiseImportMapping> = {};
      for (const name of preview.members) {
        const c = choice[name] ?? "new";
        mapping[name] =
          c === "me" ? { kind: "me" } : c === "new" ? { kind: "new", email: emails[name]?.trim() || null } : { kind: "user", userId: c };
      }
      const result = await onImport({ csv, groupName: groupName.trim() || "Imported group", groupType, mapping });
      onDone(result);
      // Everyone brought in by name gets their own invite link next.
      if (result.group.members.some((m) => m.userId.startsWith("frn_"))) setDone(result);
      else onClose();
    } catch (err) {
      setError(apiMessage(err, "The import failed. Nothing was saved."));
    } finally {
      setBusy(false);
    }
  };

  const total = preview ? preview.expenseCount + preview.paymentCount : 0;
  const fmtDate = (d: string | null) =>
    d ? new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "";

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ x: "100%" }}
          animate={{ x: 0 }}
          exit={{ x: "100%" }}
          transition={{ duration: 0.28, ease: EASE }}
          className="fixed inset-0 z-[70] flex flex-col bg-[var(--sw-bg)] text-[var(--sw-fg)]"
          role="dialog"
          aria-label="Import a group (CSV)"
        >
          <header className="flex shrink-0 items-center gap-3 border-b border-[var(--sw-line)] px-4 pb-3 pt-[max(12px,env(safe-area-inset-top))]">
            <button
              type="button"
              aria-label="Back"
              onClick={() => (done ? onClose() : preview && !busy ? setPreview(null) : onClose())}
              className={ROUND_BTN}
            >
              <ChevronLeft className="h-6 w-6" />
            </button>
            <h2 className="flex-1 text-[20px] font-bold">Import a group (CSV)</h2>
            <span className="text-[13px] font-bold text-[var(--sw-muted)]">{done ? "Invite" : preview ? "2 of 2" : "1 of 2"}</span>
          </header>

          <div className="mx-auto w-full max-w-[560px] min-h-0 flex-1 overflow-y-auto px-4 pb-8 pt-6">
            {done ? (
              <>
                <div className="flex flex-col items-center text-center">
                  <span className="flex h-20 w-20 items-center justify-center rounded-[24px] bg-[var(--sw-main)] text-[var(--sw-on-main)]">
                    <Check className="h-10 w-10" />
                  </span>
                  <h3 className="mt-4 text-[26px] font-bold leading-tight">Imported. Now invite everyone</h3>
                  <p className="mt-1 text-[15px] text-[var(--sw-muted)]">
                    Match each person to a friend, or give them a number from your contacts: when they sign up or verify
                    that number, they become that person here, with everything they paid and owe. Or share their own link.
                  </p>
                </div>
                <p className="px-1 pb-2 pt-6 text-[13px] font-bold uppercase tracking-wide text-[var(--sw-muted)]">Not joined yet</p>
                <div className="overflow-hidden rounded-2xl bg-[var(--sw-bg-2)]">
                  {done.group.members
                    .filter((m) => m.userId.startsWith("frn_"))
                    .map((m) => (
                      <UnjoinedPersonRow
                        key={m.userId}
                        name={m.displayName}
                        avatarColor={m.avatarColor ?? "#8a5a00"}
                        friends={people
                          .filter((p) => p.userId.startsWith("usr_") && !done.group.members.some((x) => x.userId === p.userId))
                          .map((p) => ({ userId: p.userId, displayName: p.displayName }))}
                        onLinkFriend={(friendUserId) => onLinkFriend(done.group.id, m.userId, friendUserId)}
                        onBindPhone={(phone) => onBindPhone(done.group.id, m.userId, phone)}
                        onShareInvite={() => onInvitePerson(done.group.id, m.userId, m.displayName)}
                      />
                    ))}
                </div>
                <p className="px-1 pt-2 text-[13px] text-[var(--sw-muted)]">
                  You can also do this later from the group&rsquo;s members.
                </p>
              </>
            ) : !preview ? (
              <>
                <div className="flex flex-col items-center text-center">
                  <span className="flex h-20 w-20 items-center justify-center rounded-[24px] bg-[var(--sw-tint)] text-[var(--sw-pos)]">
                    <FileSpreadsheet className="h-10 w-10" />
                  </span>
                  <h3 className="mt-4 text-[28px] font-bold leading-tight">Bring a group over</h3>
                  <p className="mt-1 text-[15px] text-[var(--sw-muted)]">Balances come across exactly. Nothing is saved until you confirm.</p>
                </div>

                <p className={LABEL}>How to get the file</p>
                <div className={CARD}>
                  {[
                    "Open the group in Splitwise on the web",
                    "Settings → Export as spreadsheet",
                    "Pick the CSV file below",
                  ].map((t, i) => (
                    <div key={t} className="flex items-center gap-3 border-b border-[var(--sw-line)] px-4 py-3 last:border-0">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--sw-main)] text-[13px] font-bold text-[var(--sw-on-main)]">
                        {i + 1}
                      </span>
                      <span className="text-[17px]">{t}</span>
                    </div>
                  ))}
                </div>
                <p className="px-1 pt-2 text-[13px] text-[var(--sw-muted)]">
                  SplitEco is not affiliated with or endorsed by Splitwise.
                </p>

                <label
                  className={cn(
                    "mt-6 flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed px-4 py-10 text-center transition-colors",
                    dragging ? "border-[var(--sw-accent)] bg-[var(--sw-tint)]" : "border-[var(--sw-line-strong)] hover:bg-[var(--sw-bg-2)]",
                    busy && "pointer-events-none opacity-60",
                  )}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragging(true);
                  }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragging(false);
                    const f = e.dataTransfer.files[0];
                    if (f) void readFile(f);
                  }}
                >
                  {busy ? (
                    <span className="h-7 w-7 animate-spin rounded-full border-2 border-[var(--sw-accent)] border-t-transparent" />
                  ) : (
                    <Upload className="h-7 w-7 text-[var(--sw-pos)]" />
                  )}
                  <span className="text-[17px] font-bold">{busy ? "Reading the file…" : "Choose the CSV file"}</span>
                  <span className="text-[13px] text-[var(--sw-muted)]">or drop it here · up to 5 MB</span>
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    className="sr-only"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = "";
                      if (f) void readFile(f);
                    }}
                  />
                </label>
                <p className="px-1 pt-3 text-[13px] text-[var(--sw-muted)]">
                  The export has names and amounts only: no emails, comments or receipts.
                </p>
              </>
            ) : (
              <>
                {/* What's in the file */}
                <div className="rounded-2xl bg-[var(--sw-bg-2)] p-4">
                  <div className="flex items-center gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--sw-tint)] text-[var(--sw-pos)]">
                      <FileSpreadsheet className="h-5 w-5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-bold">{fileName}</span>
                      {preview.firstDate && (
                        <span className="block text-[13px] text-[var(--sw-muted)]">
                          {fmtDate(preview.firstDate)} – {fmtDate(preview.lastDate)}
                        </span>
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={() => setPreview(null)}
                      aria-label="Choose a different file"
                      className={cn(ROUND_BTN, "h-9 w-9")}
                    >
                      <RefreshCw className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                    {[
                      [preview.expenseCount, "expenses"],
                      [preview.paymentCount, "payments"],
                      [preview.members.length, "people"],
                    ].map(([n, l]) => (
                      <div key={l as string} className="rounded-xl bg-[var(--sw-bg)] py-2.5">
                        <div className="text-[20px] font-bold tabular-nums">{n}</div>
                        <div className="text-[13px] text-[var(--sw-muted)]">{l}</div>
                      </div>
                    ))}
                  </div>
                  {preview.totalsMatch === true && (
                    <p className="mt-3 flex items-center gap-1.5 text-[13px] font-bold text-[var(--sw-pos)]">
                      <Check className="h-4 w-4" /> Rows add up to the file&rsquo;s totals
                    </p>
                  )}
                  {preview.totalsMatch === false && (
                    <p className="mt-3 flex items-center gap-1.5 text-[13px] font-bold text-[var(--sw-neg)]">
                      <AlertTriangle className="h-4 w-4" /> Rows don&rsquo;t match the file&rsquo;s totals: some were skipped
                    </p>
                  )}
                  {preview.warnings.length > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={() => setShowSkipped((v) => !v)}
                        className="mt-2 flex items-center gap-1 text-[13px] text-[var(--sw-muted)]"
                      >
                        {preview.warnings.length} rows skipped
                        <ChevronDown className={cn("h-4 w-4 transition-transform", showSkipped && "rotate-180")} />
                      </button>
                      {showSkipped && (
                        <ul className="mt-1 space-y-0.5 text-[13px] text-[var(--sw-muted)]">
                          {preview.warnings.slice(0, 20).map((w) => (
                            <li key={w}>· {w}</li>
                          ))}
                        </ul>
                      )}
                    </>
                  )}
                </div>

                {/* The new group */}
                <p className={LABEL}>New group</p>
                <div className={cn(CARD, "flex items-center gap-3 px-4 py-3")}>
                  <span className="flex shrink-0" aria-hidden>
                    <GroupTypeArt type={groupType} size={44} playing />
                  </span>
                  <input
                    value={groupName}
                    onChange={(e) => setGroupName(e.target.value)}
                    aria-label="Group name"
                    placeholder="Group name"
                    className="min-w-0 flex-1 bg-transparent text-[17px] font-bold outline-none placeholder:text-[var(--sw-muted)]"
                  />
                </div>
                <div className="mt-2 grid grid-cols-4 gap-2">
                  {TYPES.map((t) => {
                    const on = t.id === groupType;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setGroupType(t.id)}
                        aria-pressed={on}
                        className={cn(
                          "flex flex-col items-center gap-1 rounded-2xl border py-2.5 text-[13px]",
                          on ? "border-[var(--sw-accent)] bg-[var(--sw-tint)] font-bold text-[var(--sw-pos)]" : "border-transparent bg-[var(--sw-bg-2)]",
                        )}
                      >
                        <GroupTypeArt type={t.id} size={36} playing={on} />
                        {t.label}
                      </button>
                    );
                  })}
                </div>

                {/* Who is who */}
                <p className={LABEL}>Who is who</p>
                <div className="space-y-2">
                  {preview.members.map((name) => {
                    const bal = Object.entries(preview.balances[name] ?? {}).filter(([, v]) => v !== 0);
                    const c = choice[name] ?? "new";
                    const existing = c !== "me" && c !== "new" ? people.find((p) => p.userId === c) : undefined;
                    return (
                      <div key={name} className={cn(CARD, "p-3", c === "me" && "ring-2 ring-[var(--sw-accent)]")}>
                        <div className="flex items-center gap-3">
                          <SwAvatar name={name} color={existing?.avatarColor ?? colorFor(name)} size={40} />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[17px] font-bold">{name}</span>
                            <span className="block text-[13px]">
                              {bal.length === 0 ? (
                                <span className="text-[var(--sw-muted)]">settled up</span>
                              ) : (
                                bal.map(([cur, v], i) => (
                                  <span key={cur} className={v > 0 ? "text-[var(--sw-pos)]" : "text-[var(--sw-neg)]"}>
                                    {i > 0 && " · "}
                                    {v > 0 ? "gets back" : "owes"} {formatCents(Math.abs(v), cur)}
                                  </span>
                                ))
                              )}
                            </span>
                          </span>
                        </div>
                        <div className="mt-3 grid grid-cols-3 gap-1 rounded-xl bg-[var(--sw-bg)] p-1 text-[13px] font-bold">
                          <button
                            type="button"
                            onClick={() => pick(name, "me")}
                            aria-pressed={c === "me"}
                            className={cn("flex items-center justify-center gap-1 rounded-lg py-2", c === "me" ? "bg-[var(--sw-main)] text-[var(--sw-on-main)]" : "text-[var(--sw-fg-2)]")}
                          >
                            <UserRound className="h-4 w-4" /> Me
                          </button>
                          <button
                            type="button"
                            onClick={() => pick(name, "new")}
                            aria-pressed={c === "new"}
                            className={cn("flex items-center justify-center gap-1 rounded-lg py-2", c === "new" ? "bg-[var(--sw-main)] text-[var(--sw-on-main)]" : "text-[var(--sw-fg-2)]")}
                          >
                            <UserPlus className="h-4 w-4" /> New
                          </button>
                          <label
                            className={cn(
                              "relative flex items-center justify-center gap-1 rounded-lg py-2",
                              existing ? "bg-[var(--sw-main)] text-[var(--sw-on-main)]" : "text-[var(--sw-fg-2)]",
                              people.length === 0 && "opacity-40",
                            )}
                          >
                            <Users className="h-4 w-4 shrink-0" />
                            <span className="truncate">{existing ? existing.displayName : "Friend"}</span>
                            <select
                              aria-label={`Match ${name} to a friend`}
                              value={existing ? c : ""}
                              disabled={people.length === 0}
                              onChange={(e) => e.target.value && pick(name, e.target.value)}
                              className="absolute inset-0 cursor-pointer opacity-0"
                            >
                              <option value="">Choose a friend</option>
                              {people.map((p) => (
                                <option key={p.userId} value={p.userId}>
                                  {p.displayName}
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>
                        {c === "new" && (
                          <input
                            type="email"
                            inputMode="email"
                            value={emails[name] ?? ""}
                            onChange={(e) => setEmails((prev) => ({ ...prev, [name]: e.target.value }))}
                            placeholder="Their email, so they can join (optional)"
                            className="mt-2 w-full rounded-xl bg-[var(--sw-bg)] px-3 py-2.5 text-[15px] outline-none placeholder:text-[var(--sw-muted)]"
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
                {meCount === 0 && (
                  <p className="px-1 pt-2 text-[13px] text-[var(--sw-muted)]">
                    No one is marked as you. Fine for someone else&rsquo;s group, but your balances won&rsquo;t include it.
                  </p>
                )}
              </>
            )}
            {error && <p className="px-1 pt-4 text-[15px] text-[var(--sw-err-fg)]">{error}</p>}
          </div>

          {done && (
            <footer className="shrink-0 border-t border-[var(--sw-line)] bg-[var(--sw-bg)] px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-3">
              <button
                type="button"
                onClick={onClose}
                className="mx-auto flex h-12 w-full max-w-[560px] items-center justify-center rounded-full bg-[var(--sw-main)] text-[17px] font-bold text-[var(--sw-on-main)]"
              >
                Done
              </button>
            </footer>
          )}
          {preview && !done && (
            <footer className="shrink-0 border-t border-[var(--sw-line)] bg-[var(--sw-bg)] px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-3">
              <div className="mx-auto max-w-[560px]">
                {problem && <p className="pb-2 text-center text-[13px] font-bold text-[var(--sw-neg)]">{problem}</p>}
                <button
                  type="button"
                  onClick={() => void submit()}
                  disabled={busy || !!problem}
                  className="flex h-12 w-full items-center justify-center gap-2 rounded-full bg-[var(--sw-main)] text-[17px] font-bold text-[var(--sw-on-main)] disabled:opacity-50"
                >
                  {busy && <span className="h-5 w-5 animate-spin rounded-full border-2 border-white border-t-transparent" />}
                  {busy ? "Importing…" : `Import ${total} ${total === 1 ? "item" : "items"}`}
                </button>
              </div>
            </footer>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
