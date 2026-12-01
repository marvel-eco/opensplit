"use client";

import * as React from "react";
import { ChevronRight, Gauge, ReceiptText, Trash2 } from "lucide-react";
import type { SplitBill, SplitBillUsageResponse } from "@saas/contracts/splits";
import { formatCents } from "@/lib/splits-format";

// Thumbnails: bill images are full data URLs (up to 2 MB) behind an authed
// JSON route, so each row fetches its own once it scrolls into view, shrinks
// it to a small JPEG and keeps it here for the session.
const thumbCache = new Map<string, Promise<string | null>>();
const THUMB_PX = 96;

function shrink(dataUrl: string): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const r = Math.min(1, THUMB_PX / Math.min(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * r);
      c.height = Math.round(img.height * r);
      const ctx = c.getContext("2d");
      if (!ctx) return resolve(dataUrl);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL("image/jpeg", 0.7));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

function BillThumb({ bill, loadImage }: { bill: SplitBill; loadImage: (id: string) => Promise<string> }) {
  const ref = React.useRef<HTMLSpanElement>(null);
  const [src, setSrc] = React.useState<string | null>(null);
  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let alive = true;
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        let p = thumbCache.get(bill.id);
        if (!p) {
          p = loadImage(bill.id).then(shrink).catch(() => null);
          thumbCache.set(bill.id, p);
        }
        void p.then((s) => alive && setSrc(s));
      },
      { rootMargin: "200px" },
    );
    io.observe(el);
    return () => {
      alive = false;
      io.disconnect();
    };
  }, [bill.id, loadImage]);
  const Icon = bill.kind === "odometer" ? Gauge : ReceiptText;
  return (
    <span ref={ref} className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-[3px] bg-[var(--sw-bg-3)] text-[var(--sw-muted)]">
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" className="h-full w-full object-cover" />
      ) : (
        <Icon className="h-5 w-5" />
      )}
    </span>
  );
}

function formatMb(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  if (bytes > 0 && mb < 1) return "under 1 MB";
  return `${mb < 10 ? mb.toFixed(1).replace(/\.0$/, "") : Math.round(mb)} MB`;
}

/**
 * Receipt storage: one calm line and a thin bar. Near the limit (90%) it says
 * how to free space; at the limit, that new photos won't save.
 */
export function StorageUsage({ usage }: { usage: SplitBillUsageResponse }) {
  const share = usage.limitBytes > 0 ? Math.min(1, usage.usedBytes / usage.limitBytes) : 0;
  const full = usage.usedBytes >= usage.limitBytes;
  const near = !full && share >= 0.9;
  return (
    <div className="border-b border-[var(--sw-line)] px-4 py-3">
      <div className="flex items-baseline justify-between gap-3 text-[15px]">
        <span className="min-w-0">
          {formatMb(usage.usedBytes)} of {formatMb(usage.limitBytes)} receipt storage used
        </span>
        <span className="shrink-0 text-[13px] text-[var(--sw-muted)]">{Math.max(0, Math.round((usage.limitBytes - usage.usedBytes) / (1024 * 1024)))} MB left</span>
      </div>
      <div
        role="progressbar"
        aria-label="Receipt storage used"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(share * 100)}
        className="mt-2 h-1 overflow-hidden rounded-full bg-[var(--sw-bg-3)]"
      >
        <div
          className="h-full rounded-full"
          style={{ width: `${Math.max(share * 100, usage.usedBytes > 0 ? 1 : 0)}%`, background: full || near ? "var(--sw-neg)" : "var(--sw-teal)" }}
        />
      </div>
      {(near || full) && (
        <p className="mt-2 text-[13px] text-[var(--sw-neg)]">
          {full ? "Storage is full, so new receipt photos won't be saved." : "Almost full."} Delete old bills below to free space. When you delete an
          expense, you can remove its receipt too.
        </p>
      )}
    </div>
  );
}

/**
 * Account → Bills, in the group expense list's shape: date column, a 40px
 * tile (here the receipt photo), title and line, amount on the right.
 * A bill still to split starts the split; a split one opens its expense.
 */
export function BillsList({
  bills,
  loading,
  usage,
  loadImage,
  expenseLabel,
  onOpen,
  onDelete,
  onScan,
}: {
  bills: SplitBill[];
  loading: boolean;
  /** Receipt storage used, when known. */
  usage?: SplitBillUsageResponse | null;
  loadImage: (billId: string) => Promise<string>;
  /** Where a split bill went (the expense's group, say), or null. */
  expenseLabel: (bill: SplitBill) => string | null;
  onOpen: (bill: SplitBill) => void;
  onDelete: (bill: SplitBill) => void;
  onScan: () => void;
}) {
  const pending = bills.filter((b) => b.status === "pending");
  const used = bills.filter((b) => b.status === "used");

  const row = (b: SplitBill) => {
    const title = b.merchant ?? (b.kind === "odometer" ? "Odometer" : "Receipt");
    const d = new Date(b.date ?? b.createdAt);
    const ok = !Number.isNaN(d.getTime());
    const where = b.status === "used" ? expenseLabel(b) : null;
    return (
      <li key={b.id} className="flex items-center border-b border-[var(--sw-line)] last:border-0">
        <button
          type="button"
          onClick={() => onOpen(b)}
          className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-4 text-left transition-colors hover:bg-[var(--sw-bg-2)] md:py-2"
        >
          <span className="w-9 shrink-0 text-center leading-tight text-[var(--sw-muted)]">
            <span className="block text-[13px] capitalize">{ok ? d.toLocaleDateString(undefined, { month: "short" }).toLowerCase() : ""}</span>
            <span className="block text-[17px]">{ok ? d.getDate() : ""}</span>
          </span>
          <BillThumb bill={b} loadImage={loadImage} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[17px] md:font-bold">{title}</span>
            <span className="block truncate text-[15px] text-[var(--sw-muted)]">
              {b.status === "used" ? (where ? `Split · ${where}` : "Split") : b.scan.receipt ? `${b.scan.receipt.items.length} items · tap to split` : "Tap to split"}
            </span>
          </span>
          <span className="shrink-0 text-right">
            {b.totalCents != null && b.currency && <span className="block text-[17px] font-bold">{formatCents(b.totalCents, b.currency)}</span>}
            <span className={b.status === "pending" ? "block text-[13px] font-bold text-[var(--sw-pos)]" : "block text-[13px] text-[var(--sw-muted)]"}>
              {b.status === "pending" ? "to split" : "view expense"}
            </span>
          </span>
          {b.status === "used" && <ChevronRight className="h-4 w-4 shrink-0 text-[var(--sw-muted)]" />}
        </button>
        <button
          type="button"
          aria-label={`Delete ${title}`}
          onClick={() => onDelete(b)}
          className="flex h-10 w-10 shrink-0 items-center justify-center text-[var(--sw-muted)] hover:text-[var(--sw-neg)]"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </li>
    );
  };

  const header = (text: string) => (
    <div className="sticky top-0 z-10 border-b border-[var(--sw-line)] bg-[var(--sw-bg-3)] px-4 py-1 text-[13px] font-bold uppercase text-[var(--sw-muted)]">{text}</div>
  );

  return (
    <div>
      <button
        type="button"
        onClick={onScan}
        className="flex w-full items-center gap-3 border-b border-[var(--sw-line)] px-4 py-3 text-left text-[17px] font-bold text-[var(--sw-pos)] hover:bg-[var(--sw-bg-2)]"
      >
        <ReceiptText className="h-5 w-5" /> Scan a receipt
      </button>
      {usage && <StorageUsage usage={usage} />}
      {loading && bills.length === 0 ? (
        <p className="px-4 pt-4 text-[15px] text-[var(--sw-muted)]">Loading…</p>
      ) : bills.length === 0 ? (
        <p className="px-4 pt-4 text-center text-[15px] text-[var(--sw-muted)]">
          No bills yet. Scan a receipt and choose “Split later” to keep it here.
        </p>
      ) : (
        <>
          {pending.length > 0 && (
            <>
              {header(`To split · ${pending.length}`)}
              <ul>{pending.map(row)}</ul>
            </>
          )}
          {used.length > 0 && (
            <>
              {header("Already split")}
              <ul>{used.map(row)}</ul>
            </>
          )}
        </>
      )}
    </div>
  );
}
