"use client";

import * as React from "react";
import { Upload } from "lucide-react";
import type {
  SplitGroupType,
  SplitwiseImportMapping,
  SplitwiseImportPreview,
  SplitwiseImportResult,
} from "@saas/contracts/splits";
import { formatCents } from "@/lib/splits-format";
import { cn } from "@/lib/cn";
import { SwAvatar, SwModal, SW_BTN, SW_BTN_GREY, SW_BTN_TEAL, SW_INPUT } from "./sw-ui";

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

/**
 * Import a group from Splitwise's "Export as spreadsheet" CSV:
 * pick the file → preview → match people → import.
 */
export function ImportSplitwiseSheet({
  open,
  onClose,
  actorName,
  people,
  onPreview,
  onImport,
  onDone,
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
}) {
  const [csv, setCsv] = React.useState("");
  const [fileName, setFileName] = React.useState("");
  const [preview, setPreview] = React.useState<SplitwiseImportPreview | null>(null);
  const [groupName, setGroupName] = React.useState("");
  const [groupType, setGroupType] = React.useState<SplitGroupType>("other");
  const [choice, setChoice] = React.useState<Record<string, string>>({}); // "me" | "new" | userId
  const [emails, setEmails] = React.useState<Record<string, string>>({});
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open) return;
    setCsv("");
    setFileName("");
    setPreview(null);
    setGroupName("");
    setGroupType("other");
    setChoice({});
    setEmails({});
    setError(null);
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
      setGroupName(file.name.replace(/\.csv$/i, "").replace(/[_-]+/g, " ").replace(/\s*\d{4}\s+\d{2}\s+\d{2}.*$/, "").trim() || "Imported from Splitwise");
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

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!preview) return;
    if (meCount > 1) return setError("Only one person can be you.");
    if (duplicate) return setError("Two people in the file are matched to the same person.");
    setBusy(true);
    setError(null);
    try {
      const mapping: Record<string, SplitwiseImportMapping> = {};
      for (const name of preview.members) {
        const c = choice[name] ?? "new";
        mapping[name] =
          c === "me" ? { kind: "me" } : c === "new" ? { kind: "new", email: emails[name]?.trim() || null } : { kind: "user", userId: c };
      }
      const result = await onImport({ csv, groupName: groupName.trim() || "Imported from Splitwise", groupType, mapping });
      onDone(result);
      onClose();
    } catch (err) {
      setError(apiMessage(err, "The import failed. Nothing was saved."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SwModal
      open={open}
      onClose={onClose}
      title="Import from Splitwise"
      width={520}
      {...(preview ? { formId: "import-splitwise-form" } : {})}
      saveLabel="Import"
      footer={
        <>
          <button type="button" onClick={onClose} className={cn(SW_BTN, SW_BTN_GREY)}>
            Cancel
          </button>
          {preview && (
            <button type="submit" form="import-splitwise-form" disabled={busy} className={cn(SW_BTN, SW_BTN_TEAL)}>
              {busy ? "Importing…" : `Import ${preview.expenseCount + preview.paymentCount} items`}
            </button>
          )}
        </>
      }
    >
      {!preview ? (
        <div className="space-y-4 px-6 py-5 text-[15px]">
          <ol className="list-decimal space-y-1 pl-5 text-[var(--sw-fg-2)]">
            <li>In Splitwise on the web, open the group you want to bring over.</li>
            <li>
              Choose <strong>Export as spreadsheet</strong> (in the group&rsquo;s settings) and save the CSV file.
            </li>
            <li>Pick that file below. Nothing is saved until you confirm.</li>
          </ol>
          <label
            className={cn(
              "flex cursor-pointer flex-col items-center gap-2 rounded-[6px] border-2 border-dashed border-[var(--sw-line-strong)] px-4 py-8 text-center hover:bg-[var(--sw-bg-2)]",
              busy && "pointer-events-none opacity-60",
            )}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const f = e.dataTransfer.files[0];
              if (f) void readFile(f);
            }}
          >
            <Upload className="h-6 w-6 text-[var(--sw-pos)]" />
            <span className="font-bold">{busy ? "Reading…" : "Choose the CSV file"}</span>
            <span className="text-[13px] text-[var(--sw-muted)]">or drop it here · up to 5 MB</span>
            <input
              type="file"
              accept=".csv,text/csv"
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void readFile(f);
              }}
            />
          </label>
          <p className="text-[13px] text-[var(--sw-muted)]">
            Splitwise&rsquo;s export has names and amounts only — no emails, comments or receipts. Balances come across
            exactly; for each expense, who paid and who owed is rebuilt to give the same balances.
          </p>
          {error && <p className="text-[15px] text-[var(--sw-err-fg)]">{error}</p>}
        </div>
      ) : (
        <form id="import-splitwise-form" onSubmit={submit} className="space-y-5 px-6 py-5 text-[15px]">
          <div className="rounded-[4px] border border-[var(--sw-line)] bg-[var(--sw-bg-2)] px-3 py-2">
            <p className="truncate font-bold">{fileName}</p>
            <p className="text-[var(--sw-fg-2)]">
              {preview.expenseCount} expenses · {preview.paymentCount} payments · {preview.currencies.join(", ")}
              {preview.firstDate && ` · ${preview.firstDate} to ${preview.lastDate}`}
            </p>
            {preview.totalsMatch === true && (
              <p className="text-[var(--sw-pos)]">✓ The rows add up to Splitwise&rsquo;s totals.</p>
            )}
            {preview.totalsMatch === false && (
              <p className="text-[var(--sw-neg)]">
                The rows don&rsquo;t add up to Splitwise&rsquo;s &ldquo;Total balance&rdquo; row — some rows were skipped.
              </p>
            )}
            {preview.warnings.length > 0 && (
              <details className="mt-1 text-[13px] text-[var(--sw-muted)]">
                <summary className="cursor-pointer">{preview.warnings.length} rows skipped</summary>
                <ul className="mt-1 list-disc pl-4">
                  {preview.warnings.slice(0, 20).map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              </details>
            )}
          </div>

          <div className="flex gap-2">
            <label className="flex-1">
              <span className="text-[13px] font-bold uppercase text-[var(--sw-muted)]">Group name</span>
              <input value={groupName} onChange={(e) => setGroupName(e.target.value)} className={cn(SW_INPUT, "text-[17px]")} />
            </label>
            <label>
              <span className="text-[13px] font-bold uppercase text-[var(--sw-muted)]">Type</span>
              <select
                value={groupType}
                onChange={(e) => setGroupType(e.target.value as SplitGroupType)}
                className="block rounded-[3px] border border-[var(--sw-line-strong)] bg-[var(--sw-bg)] px-2 py-1"
              >
                <option value="trip">Trip</option>
                <option value="home">Home</option>
                <option value="couple">Couple</option>
                <option value="other">Other</option>
              </select>
            </label>
          </div>

          <div>
            <p className="text-[13px] font-bold uppercase text-[var(--sw-muted)]">Who is who</p>
            <ul className="mt-1 divide-y divide-[var(--sw-line)]">
              {preview.members.map((name) => {
                const bal = Object.entries(preview.balances[name] ?? {}).filter(([, v]) => v !== 0);
                const c = choice[name] ?? "new";
                return (
                  <li key={name} className="py-2">
                    <div className="flex items-center gap-2">
                      <SwAvatar name={name} color="#8a8a8a" size={28} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-bold">{name}</p>
                        <p className="text-[13px] text-[var(--sw-muted)]">
                          {bal.length === 0
                            ? "settled up"
                            : bal
                                .map(([cur, v]) => `${v > 0 ? "gets back" : "owes"} ${formatCents(Math.abs(v), cur)}`)
                                .join(" · ")}
                        </p>
                      </div>
                      <select
                        aria-label={`Who is ${name}`}
                        value={c}
                        onChange={(e) => setChoice((prev) => ({ ...prev, [name]: e.target.value }))}
                        className="max-w-[45%] rounded-[3px] border border-[var(--sw-line-strong)] bg-[var(--sw-bg)] px-2 py-1"
                      >
                        <option value="me">This is me</option>
                        <option value="new">New person</option>
                        {people.length > 0 && (
                          <optgroup label="Existing people">
                            {people.map((p) => (
                              <option key={p.userId} value={p.userId}>
                                {p.displayName}
                              </option>
                            ))}
                          </optgroup>
                        )}
                      </select>
                    </div>
                    {c === "new" && (
                      <input
                        type="email"
                        value={emails[name] ?? ""}
                        onChange={(e) => setEmails((prev) => ({ ...prev, [name]: e.target.value }))}
                        placeholder="Email (optional)"
                        className="ml-9 mt-1 w-[calc(100%-2.25rem)] rounded-[3px] border border-[var(--sw-line-strong)] bg-[var(--sw-bg)] px-2 py-1 text-[15px]"
                      />
                    )}
                  </li>
                );
              })}
            </ul>
            {meCount === 0 && (
              <p className="mt-1 text-[13px] text-[var(--sw-neg)]">
                None of these is marked as you. That&rsquo;s fine for someone else&rsquo;s group, but your balances won&rsquo;t include it.
              </p>
            )}
          </div>

          {error && <p className="text-[15px] text-[var(--sw-err-fg)]">{error}</p>}
          <button
            type="button"
            onClick={() => setPreview(null)}
            className="text-[13px] text-[var(--sw-link)] hover:underline"
          >
            Choose a different file
          </button>
        </form>
      )}
    </SwModal>
  );
}
