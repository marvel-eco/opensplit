"use client";

import * as React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Camera, ChevronLeft, Gauge, ImageUp, ListChecks, Paperclip, ReceiptText, RotateCcw, Sparkles, Split, X } from "lucide-react";
import { CURRENCIES, formatCents } from "@/lib/splits-format";
import { cn } from "@/lib/cn";
import { ROUND_BTN, SwitchKnob } from "./kit";

/** What the server's AI scan returns (mirrors `SplitScanResult` in contracts). */
export interface ScanResult {
  kind: "receipt" | "odometer" | "other";
  confidence: number;
  receipt: null | {
    merchant: string | null;
    date: string | null;
    currency: string | null;
    items: Array<{ name: string; quantity: number; unitCents: number | null; totalCents: number }>;
    subtotalCents: number | null;
    taxCents: number | null;
    taxLabel: string | null;
    serviceCents: number | null;
    discountCents: number | null;
    tipCents: number | null;
    totalCents: number | null;
    category: string | null;
  };
  odometer: null | { reading: number; unit: "km" | "mi" };
  summary: string;
}

export interface ReceiptChoice {
  itemized: boolean;
  include: { tax: boolean; service: boolean; discount: boolean; tip: boolean };
  receipt: NonNullable<ScanResult["receipt"]>;
  imageDataUrl: string;
}

export interface TripChoice {
  description: string;
  amountCents: number;
  distance: number;
  unit: "km" | "mi";
  notes: string;
}

type Hint = "receipt" | "odometer" | null;
type Stage = "pick" | "photo" | "scanning" | "receipt" | "odometer" | "other" | "error";

const EASE = [0.2, 0.8, 0.2, 1] as const;
const LABEL = "px-1 pb-2 pt-6 text-[13px] font-bold uppercase tracking-wide text-[var(--sw-muted)]";

/** Shrink a photo before upload: longest side 1600px, JPEG. */
async function prepare(file: File): Promise<{ base64: string; dataUrl: string }> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
  return { dataUrl, base64: dataUrl.slice(dataUrl.indexOf(",") + 1) };
}

function Segmented<T extends string>({
  value,
  options,
  onChange,
  id,
}: {
  value: T;
  options: Array<{ id: T; label: string; Icon?: typeof Camera }>;
  onChange: (v: T) => void;
  id: string;
}) {
  return (
    <div className="relative grid rounded-full bg-[var(--sw-bg-2)] p-1" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map((o) => {
        const on = o.id === value;
        return (
          <button
            key={o.id}
            type="button"
            onClick={() => onChange(o.id)}
            aria-pressed={on}
            className={cn("relative flex h-10 items-center justify-center gap-1.5 rounded-full text-[15px] font-bold", on ? "text-white" : "text-[var(--sw-muted)]")}
          >
            {on && (
              <motion.span layoutId={`seg-${id}`} transition={{ type: "spring", stiffness: 500, damping: 40 }} className="absolute inset-0 rounded-full bg-[var(--sw-teal)]" />
            )}
            {o.Icon && <o.Icon className="relative h-4 w-4" />}
            <span className="relative">{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Scan a receipt or an odometer, answer a couple of questions, then go split it. */
export function ScanSheet({
  open,
  currency,
  onClose,
  onScan,
  onReceipt,
  onTrip,
  onSaveLater,
  initialFile = null,
  onAttach,
}: {
  /** Attach the photo to the expense as is, without reading it. */
  onAttach?: (imageDataUrl: string) => Promise<void>;
  /** A photo shared into SplitEco from another app: read it straight away. */
  initialFile?: File | null;
  /** Keep the scan in Account → Bills to split later. */
  onSaveLater: (result: ScanResult, imageDataUrl: string) => Promise<void>;
  open: boolean;
  /** The expense's currency, used when the receipt doesn't say and for trip costs. */
  currency: string;
  onClose: () => void;
  onScan: (image: string, mediaType: "image/jpeg", hint: Hint) => Promise<ScanResult>;
  onReceipt: (choice: ReceiptChoice) => void;
  onTrip: (choice: TripChoice) => void;
}) {
  const camRef = React.useRef<HTMLInputElement>(null);
  const libRef = React.useRef<HTMLInputElement>(null);
  // The AI works out what the photo is; there's no receipt/odometer choice to make.
  const hint = "auto" as "auto" | "receipt" | "odometer";
  const [stage, setStage] = React.useState<Stage>("pick");
  const [image, setImage] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<ScanResult | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  // receipt answers
  const [mode, setMode] = React.useState<"items" | "total">("items");
  const [include, setInclude] = React.useState({ tax: true, service: true, discount: true, tip: true });
  // odometer answers
  const [readingIs, setReadingIs] = React.useState<"end" | "start">("end");
  const [scanned, setScanned] = React.useState("");
  const [other, setOther] = React.useState("");
  const [rate, setRate] = React.useState("");
  const [from, setFrom] = React.useState("");
  const [to, setTo] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  const [base64, setBase64] = React.useState<string | null>(null);
  /** The photo as is, unread: what a bill holds when AI wasn't asked. */
  const PHOTO_ONLY: ScanResult = { kind: "other", confidence: 0, receipt: null, odometer: null, summary: "Receipt photo" };
  const saveLater = async (photoOnly = false) => {
    if ((!result && !photoOnly) || !image || saving) return;
    setSaving(true);
    setError(null);
    try {
      await onSaveLater(photoOnly ? PHOTO_ONLY : result!, image);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save it");
    } finally {
      setSaving(false);
    }
  };
  const laterButton = (
    <button
      type="button"
      onClick={() => void saveLater()}
      disabled={saving}
      className="mx-auto mt-1 flex h-11 w-full max-w-[520px] items-center justify-center text-[15px] font-bold text-[var(--sw-pos)] disabled:opacity-50"
    >
      {saving ? "Saving…" : "Split later · save to Bills"}
    </button>
  );

  React.useEffect(() => {
    if (!open) return;
    setStage("pick");
    setImage(null);
    setResult(null);
    setError(null);
    setOther("");
    setFrom("");
    setTo("");
    try {
      setRate(window.localStorage.getItem("spliteco.tripRate") ?? "");
    } catch {
      // storage blocked
    }
  }, [open]);

  const ranFile = React.useRef<File | null>(null);
  React.useEffect(() => {
    if (open && initialFile && ranFile.current !== initialFile) {
      ranFile.current = initialFile;
      void run(initialFile);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialFile]);

  /** A photo was taken or picked: show it and let the person choose what to do. */
  const run = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    try {
      const { base64: b64, dataUrl } = await prepare(file);
      setImage(dataUrl);
      setBase64(b64);
      setResult(null);
      setStage("photo");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't open that photo");
      setStage("error");
    } finally {
      if (camRef.current) camRef.current.value = "";
      if (libRef.current) libRef.current.value = "";
    }
  };

  const attach = async () => {
    if (!image || !onAttach || saving) return;
    setSaving(true);
    setError(null);
    try {
      await onAttach(image);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't attach it");
    } finally {
      setSaving(false);
    }
  };

  /** Read the photo with AI. */
  const analyse = async () => {
    if (!base64) return;
    setError(null);
    try {
      setStage("scanning");
      const r = await onScan(base64, "image/jpeg", hint === "auto" ? null : hint);
      setResult(r);
      if (r.kind === "receipt" && r.receipt) {
        const rc = r.receipt;
        setMode(rc.items.length > 1 ? "items" : "total");
        setInclude({ tax: !!rc.taxCents, service: !!rc.serviceCents, discount: !!rc.discountCents, tip: !!rc.tipCents });
        setStage("receipt");
      } else if (r.kind === "odometer" && r.odometer) {
        setScanned(String(r.odometer.reading));
        setStage("odometer");
      } else setStage("other");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't read that photo");
      setStage("error");
    } finally {
      if (camRef.current) camRef.current.value = "";
      if (libRef.current) libRef.current.value = "";
    }
  };

  const rc = result?.receipt ?? null;
  const cur = rc?.currency || currency;
  const symbol = CURRENCIES.find((c) => c.code === currency)?.symbol ?? currency;

  // Trip maths
  const unit = result?.odometer?.unit ?? "km";
  const a = Number(scanned) || 0;
  const b = Number(other) || 0;
  const start = readingIs === "end" ? b : a;
  const end = readingIs === "end" ? a : b;
  const distance = Math.max(0, Math.round((end - start) * 10) / 10);
  const rateCents = Math.round((Number(rate) || 0) * 100);
  const tripCents = Math.round(distance * rateCents);
  const tripReady = distance > 0 && rateCents > 0;

  const header = (title: string, back?: () => void) => (
    <header className="flex shrink-0 items-center gap-3 px-4 pb-3 pt-[max(12px,env(safe-area-inset-top))]">
      <button type="button" aria-label={back ? "Back" : "Close"} onClick={back ?? onClose} className={ROUND_BTN}>
        {back ? <ChevronLeft className="h-6 w-6" /> : <X className="h-6 w-6" />}
      </button>
      <h2 className="flex-1 text-[20px] font-bold">{title}</h2>
    </header>
  );

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ y: "100%" }}
          animate={{ y: 0 }}
          exit={{ y: "100%" }}
          transition={{ duration: 0.32, ease: EASE }}
          className="fixed inset-0 z-[80] flex flex-col bg-[var(--sw-bg)] text-[var(--sw-fg)]"
          role="dialog"
          aria-label="Scan"
        >
          <input ref={camRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => void run(e.target.files?.[0])} />
          <input ref={libRef} type="file" accept="image/*" className="hidden" onChange={(e) => void run(e.target.files?.[0])} />

          <AnimatePresence mode="wait">
            {/* 1 · Pick */}
            {stage === "pick" && (
              <motion.div key="pick" className="flex min-h-0 flex-1 flex-col" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                {header("Scan")}
                <div className="mx-auto flex w-full max-w-[480px] flex-1 flex-col px-5">
                  <div className="relative mt-4 flex flex-1 flex-col items-center justify-center overflow-hidden rounded-[28px] bg-[var(--sw-bg-2)]">
                    {/* viewfinder corners */}
                    {["left-6 top-6 border-l-4 border-t-4 rounded-tl-2xl", "right-6 top-6 border-r-4 border-t-4 rounded-tr-2xl", "bottom-6 left-6 border-b-4 border-l-4 rounded-bl-2xl", "bottom-6 right-6 border-b-4 border-r-4 rounded-br-2xl"].map((c) => (
                      <span key={c} className={cn("absolute h-10 w-10 border-[var(--sw-teal)]", c)} aria-hidden />
                    ))}
                    <motion.span
                      animate={{ y: [0, -6, 0] }}
                      transition={{ duration: 2.4, repeat: Infinity, ease: "easeInOut" }}
                      className="flex h-20 w-20 items-center justify-center rounded-full bg-[var(--sw-tint)]"
                    >
                      {hint === "odometer" ? <Gauge className="h-9 w-9 text-[var(--sw-pos)]" /> : <ReceiptText className="h-9 w-9 text-[var(--sw-pos)]" />}
                    </motion.span>
                    <p className="mt-5 text-[20px] font-bold">Snap a bill</p>
                    <p className="mt-1 max-w-[260px] text-center text-[15px] text-[var(--sw-muted)]">
                      Attach the photo, or let AI read it and set up the split
                    </p>
                  </div>
                  <div className="py-3" />
                </div>
                <div className="shrink-0 px-5 pb-[max(16px,env(safe-area-inset-bottom))]">
                  <div className="mx-auto flex max-w-[480px] items-center gap-3">
                    <button type="button" onClick={() => libRef.current?.click()} aria-label="Choose from photos" className="flex h-14 w-14 items-center justify-center rounded-full bg-[var(--sw-bg-2)]">
                      <ImageUp className="h-6 w-6" />
                    </button>
                    <button
                      type="button"
                      onClick={() => camRef.current?.click()}
                      className="flex h-14 flex-1 items-center justify-center gap-2 rounded-full bg-[var(--sw-teal)] text-[17px] font-bold text-white"
                    >
                      <Camera className="h-5 w-5" /> Take photo
                    </button>
                  </div>
                </div>
              </motion.div>
            )}

            {/* 1b · Photo taken: attach it, read it, or keep it for later */}
            {stage === "photo" && image && (
              <motion.div key="photo" className="flex min-h-0 flex-1 flex-col" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                {header("Receipt", () => setStage("pick"))}
                <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-6">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={image} alt="Receipt" className="block max-h-[50vh] w-full max-w-[340px] rounded-[24px] object-contain shadow-[0_12px_40px_rgba(0,0,0,0.25)]" />
                  {error && <p className="mt-3 text-center text-[13px] text-[var(--sw-err-fg)]">{error}</p>}
                </div>
                <div className="shrink-0 space-y-2 px-5 pb-[max(16px,env(safe-area-inset-bottom))] pt-3">
                  <div className="mx-auto max-w-[480px] space-y-2">
                    <button
                      type="button"
                      onClick={() => void analyse()}
                      disabled={saving}
                      className="flex h-14 w-full items-center justify-center gap-2 rounded-full bg-[var(--sw-teal)] text-[17px] font-bold text-white disabled:opacity-50"
                    >
                      <Sparkles className="h-5 w-5" /> Read with AI
                    </button>
                    {onAttach && (
                      <button
                        type="button"
                        onClick={() => void attach()}
                        disabled={saving}
                        className="flex h-14 w-full items-center justify-center gap-2 rounded-full bg-[var(--sw-bg-2)] text-[17px] font-bold disabled:opacity-50"
                      >
                        <Paperclip className="h-5 w-5" /> {saving ? "Attaching…" : "Just attach it"}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void saveLater(true)}
                      disabled={saving}
                      className="flex h-11 w-full items-center justify-center text-[15px] font-bold text-[var(--sw-pos)] disabled:opacity-50"
                    >
                      Split later · save to Bills
                    </button>
                  </div>
                </div>
              </motion.div>
            )}

            {/* 2 · Scanning */}
            {stage === "scanning" && image && (
              <motion.div key="scan" className="flex min-h-0 flex-1 flex-col" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                {header("Reading…")}
                <div className="flex flex-1 flex-col items-center justify-center px-6">
                  <div className="relative w-full max-w-[320px] overflow-hidden rounded-[24px] shadow-[0_12px_40px_rgba(0,0,0,0.25)]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={image} alt="" className="block max-h-[52vh] w-full object-cover" />
                    <motion.span
                      className="absolute inset-x-0 h-16 bg-gradient-to-b from-transparent via-[rgba(31,138,109,0.45)] to-transparent"
                      initial={{ top: "-15%" }}
                      animate={{ top: ["-15%", "100%"] }}
                      transition={{ duration: 1.6, repeat: Infinity, ease: "easeInOut" }}
                      aria-hidden
                    />
                    <span className="absolute inset-0 ring-2 ring-inset ring-[var(--sw-teal)]" style={{ borderRadius: 24 }} aria-hidden />
                  </div>
                  <p className="mt-6 flex items-center gap-2 text-[17px] font-bold">
                    <Sparkles className="h-5 w-5 text-[var(--sw-pos)]" /> Reading your {hint === "odometer" ? "odometer" : hint === "receipt" ? "receipt" : "photo"}
                  </p>
                  <div className="mt-3 flex gap-1.5" aria-hidden>
                    {[0, 1, 2].map((i) => (
                      <motion.span key={i} className="h-2 w-2 rounded-full bg-[var(--sw-teal)]" animate={{ opacity: [0.25, 1, 0.25] }} transition={{ duration: 1, repeat: Infinity, delay: i * 0.2 }} />
                    ))}
                  </div>
                </div>
              </motion.div>
            )}

            {/* 3a · Receipt */}
            {stage === "receipt" && rc && (
              <motion.div key="receipt" className="flex min-h-0 flex-1 flex-col" initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }}>
                {header("Receipt", () => setStage("pick"))}
                <div className="mx-auto w-full max-w-[520px] min-h-0 flex-1 overflow-y-auto px-4 pb-6">
                  <div className="flex items-center gap-4 rounded-[24px] bg-[var(--sw-bg-2)] p-4">
                    {image && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={image} alt="" className="h-20 w-16 shrink-0 rounded-xl object-cover" />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[17px] font-bold">{rc.merchant ?? "Receipt"}</p>
                      <p className="text-[13px] text-[var(--sw-muted)]">
                        {rc.items.length} item{rc.items.length === 1 ? "" : "s"}
                        {rc.date ? ` · ${new Date(rc.date).toLocaleDateString(undefined, { day: "numeric", month: "short" })}` : ""}
                      </p>
                      <p className="mt-1 text-[28px] font-bold leading-none tabular-nums">{rc.totalCents != null ? formatCents(rc.totalCents, cur) : "—"}</p>
                    </div>
                  </div>
                  {result && result.confidence < 0.6 && (
                    <p className="mt-3 rounded-xl bg-[var(--sw-note-bg)] px-3 py-2 text-[13px] text-[var(--sw-note-fg)]">
                      The photo was hard to read. Check the numbers on the next screen.
                    </p>
                  )}

                  <p className={LABEL}>How do you want to split it?</p>
                  <Segmented
                    id="mode"
                    value={mode}
                    onChange={setMode}
                    options={[
                      { id: "items", label: "By item", Icon: ListChecks },
                      { id: "total", label: "The total", Icon: Split },
                    ]}
                  />
                  <p className="px-1 pt-2 text-[13px] text-[var(--sw-muted)]">
                    {mode === "items" ? "Pick who had each item next. Tax and extras are shared by what each person had." : "Split the full amount between people."}
                  </p>

                  {mode === "items" && rc.items.length > 0 && (
                    <>
                      <p className={LABEL}>Items found</p>
                      <ul className="overflow-hidden rounded-2xl bg-[var(--sw-bg-2)]">
                        {rc.items.slice(0, 8).map((it, i) => (
                          <motion.li
                            key={i}
                            initial={{ opacity: 0, x: -8 }}
                            animate={{ opacity: 1, x: 0 }}
                            transition={{ delay: i * 0.04 }}
                            className="flex items-center gap-3 border-b border-[var(--sw-line)] px-4 py-2.5 last:border-0"
                          >
                            <span className="min-w-0 flex-1 truncate text-[15px]">
                              {it.quantity > 1 && <span className="mr-1 text-[var(--sw-muted)]">{it.quantity}×</span>}
                              {it.name}
                            </span>
                            <span className="text-[15px] font-bold tabular-nums">{formatCents(it.totalCents, cur)}</span>
                          </motion.li>
                        ))}
                        {rc.items.length > 8 && <li className="px-4 py-2.5 text-[13px] text-[var(--sw-muted)]">+ {rc.items.length - 8} more</li>}
                      </ul>
                    </>
                  )}

                  {(rc.taxCents || rc.serviceCents || rc.discountCents || rc.tipCents) && (
                    <>
                      <p className={LABEL}>Include</p>
                      <div className="overflow-hidden rounded-2xl bg-[var(--sw-bg-2)]">
                        {(
                          [
                            ["tax", rc.taxLabel || "Tax", rc.taxCents],
                            ["service", "Service charge", rc.serviceCents],
                            ["tip", "Tip", rc.tipCents],
                            ["discount", "Discount", rc.discountCents],
                          ] as const
                        )
                          .filter(([, , v]) => !!v)
                          .map(([k, label, v]) => (
                            <button
                              key={k}
                              type="button"
                              role="switch"
                              aria-checked={include[k]}
                              onClick={() => setInclude((s) => ({ ...s, [k]: !s[k] }))}
                              className="flex w-full items-center gap-3 border-b border-[var(--sw-line)] px-4 py-3 text-left last:border-0"
                            >
                              <span className="flex-1 text-[17px]">{label}</span>
                              <span className={cn("text-[15px] tabular-nums", k === "discount" ? "text-[var(--sw-pos)]" : "text-[var(--sw-muted)]")}>
                                {k === "discount" ? "−" : "+"}
                                {formatCents(v!, cur)}
                              </span>
                              <SwitchKnob on={include[k]} />
                            </button>
                          ))}
                      </div>
                    </>
                  )}
                </div>
                <div className="shrink-0 border-t border-[var(--sw-line)] px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-3">
                  <button
                    type="button"
                    onClick={() => onReceipt({ itemized: mode === "items", include, receipt: rc, imageDataUrl: image ?? "" })}
                    className="mx-auto flex h-12 w-full max-w-[520px] items-center justify-center rounded-full bg-[var(--sw-teal)] text-[17px] font-bold text-white"
                  >
                    Continue to split
                  </button>
                  {laterButton}
                  {error && <p className="text-center text-[13px] text-[var(--sw-err-fg)]">{error}</p>}
                </div>
              </motion.div>
            )}

            {/* 3b · Odometer */}
            {stage === "odometer" && (
              <motion.div key="odo" className="flex min-h-0 flex-1 flex-col" initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }}>
                {header("Trip", () => setStage("pick"))}
                <div className="mx-auto w-full max-w-[520px] min-h-0 flex-1 overflow-y-auto px-4 pb-6">
                  <div className="flex flex-col items-center rounded-[24px] bg-[var(--sw-bg-2)] px-4 py-5 text-center">
                    <Gauge className="h-8 w-8 text-[var(--sw-pos)]" />
                    <p className="mt-2 text-[13px] text-[var(--sw-muted)]">Reading on the photo</p>
                    <input
                      inputMode="decimal"
                      value={scanned}
                      onChange={(e) => setScanned(e.target.value.replace(/[^0-9.]/g, ""))}
                      aria-label="Scanned reading"
                      className="w-full bg-transparent text-center text-[34px] font-bold tabular-nums tracking-wider outline-none"
                    />
                    <p className="text-[13px] text-[var(--sw-muted)]">{unit}</p>
                  </div>

                  <p className={LABEL}>This reading is the</p>
                  <Segmented
                    id="which"
                    value={readingIs}
                    onChange={setReadingIs}
                    options={[
                      { id: "start", label: "Start" },
                      { id: "end", label: "End" },
                    ]}
                  />

                  <p className={LABEL}>{readingIs === "end" ? "Reading at the start" : "Reading at the end"}</p>
                  <input
                    inputMode="decimal"
                    value={other}
                    onChange={(e) => setOther(e.target.value.replace(/[^0-9.]/g, ""))}
                    placeholder={readingIs === "end" ? "e.g. 24210" : "e.g. 24380"}
                    className="h-12 w-full rounded-2xl bg-[var(--sw-bg-2)] px-4 text-[17px] tabular-nums outline-none placeholder:text-[var(--sw-muted)]"
                  />

                  <p className={LABEL}>Trip</p>
                  <div className="overflow-hidden rounded-2xl bg-[var(--sw-bg-2)]">
                    <label className="flex items-center gap-3 border-b border-[var(--sw-line)] px-4 py-3">
                      <span className="w-14 text-[15px] text-[var(--sw-muted)]">From</span>
                      <input value={from} onChange={(e) => setFrom(e.target.value)} placeholder="Starting point" className="min-w-0 flex-1 bg-transparent text-[17px] outline-none placeholder:text-[var(--sw-muted)]" />
                    </label>
                    <label className="flex items-center gap-3 border-b border-[var(--sw-line)] px-4 py-3">
                      <span className="w-14 text-[15px] text-[var(--sw-muted)]">To</span>
                      <input value={to} onChange={(e) => setTo(e.target.value)} placeholder="Destination" className="min-w-0 flex-1 bg-transparent text-[17px] outline-none placeholder:text-[var(--sw-muted)]" />
                    </label>
                    <label className="flex items-center gap-3 px-4 py-3">
                      <span className="flex-1 text-[15px] text-[var(--sw-muted)]">Cost per {unit}</span>
                      <span className="text-[17px] text-[var(--sw-muted)]">{symbol}</span>
                      <input
                        inputMode="decimal"
                        value={rate}
                        onChange={(e) => setRate(e.target.value.replace(/[^0-9.]/g, ""))}
                        placeholder="0.00"
                        className="w-20 bg-transparent text-right text-[17px] tabular-nums outline-none placeholder:text-[var(--sw-muted)]"
                      />
                    </label>
                  </div>

                  <motion.div layout className="mt-5 flex items-center justify-between rounded-2xl border border-[var(--sw-line)] px-4 py-3">
                    <span>
                      <span className="block text-[13px] text-[var(--sw-muted)]">Distance</span>
                      <span className="text-[20px] font-bold tabular-nums">
                        {distance} {unit}
                      </span>
                    </span>
                    <span className="text-right">
                      <span className="block text-[13px] text-[var(--sw-muted)]">Trip cost</span>
                      <span className="text-[20px] font-bold tabular-nums text-[var(--sw-pos)]">{formatCents(tripCents, currency)}</span>
                    </span>
                  </motion.div>
                  {b > 0 && end <= start && <p className="pt-2 text-[13px] text-[var(--sw-err-fg)]">The end reading should be higher than the start.</p>}
                </div>
                <div className="shrink-0 border-t border-[var(--sw-line)] px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-3">
                  <button
                    type="button"
                    disabled={!tripReady}
                    onClick={() => {
                      try {
                        window.localStorage.setItem("spliteco.tripRate", rate);
                      } catch {
                        // storage blocked
                      }
                      const route = from && to ? `${from} → ${to}` : from || to;
                      onTrip({
                        description: route ? `Drive · ${route}` : `Drive · ${distance} ${unit}`,
                        amountCents: tripCents,
                        distance,
                        unit,
                        notes: `Odometer ${start} → ${end} ${unit} (${distance} ${unit}) at ${symbol}${(rateCents / 100).toFixed(2)}/${unit}`,
                      });
                    }}
                    className="mx-auto flex h-12 w-full max-w-[520px] items-center justify-center rounded-full bg-[var(--sw-teal)] text-[17px] font-bold text-white disabled:opacity-40"
                  >
                    Continue to split
                  </button>
                  {laterButton}
                  {error && <p className="text-center text-[13px] text-[var(--sw-err-fg)]">{error}</p>}
                </div>
              </motion.div>
            )}

            {/* 3c · Not recognised / error */}
            {(stage === "other" || stage === "error") && (
              <motion.div key="other" className="flex min-h-0 flex-1 flex-col" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                {header("Scan")}
                <div className="flex flex-1 flex-col items-center justify-center px-8 text-center">
                  <span className="flex h-16 w-16 items-center justify-center rounded-full bg-[var(--sw-bg-2)]">
                    <ReceiptText className="h-8 w-8 text-[var(--sw-muted)]" />
                  </span>
                  <p className="mt-4 text-[20px] font-bold">{stage === "error" ? "Couldn't scan that" : "That doesn't look like a receipt"}</p>
                  <p className="mt-1 text-[15px] text-[var(--sw-muted)]">
                    {stage === "error" ? error : result?.summary || "Try a sharper photo of a receipt or an odometer, in good light."}
                  </p>
                  <button type="button" onClick={() => setStage("pick")} className="mt-6 flex h-12 items-center gap-2 rounded-full bg-[var(--sw-teal)] px-6 text-[17px] font-bold text-white">
                    <RotateCcw className="h-5 w-5" /> Try again
                  </button>
                  {image && (onAttach || true) && (
                    <button type="button" onClick={() => setStage("photo")} className="mt-3 text-[15px] font-bold text-[var(--sw-pos)]">
                      Keep the photo without AI
                    </button>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
