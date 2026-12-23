"use client";

import type { SplitScanOdometer } from "@saas/contracts/splits";
import { OdometerTrip } from "./odometer-trip";

import * as React from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Camera, ChevronLeft, Crop, Gauge, ImageUp, ListChecks, Paperclip, ReceiptText, RotateCcw, Sparkles, Split, X } from "lucide-react";
import { formatCents } from "@/lib/splits-format";
import { cn } from "@/lib/cn";
import { ROUND_BTN, SwitchKnob } from "./kit";
import { CARD_RADIUS, CARD_SHADOW, CropEditor, LiveCamera, ReceiptPop, developSnap, type Capture, type Snap } from "./live-camera";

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
  odometer: SplitScanOdometer | null;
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

/** The camera fades, except into a capture, which already covers it (`custom`). */
const LIVE = {
  on: { opacity: 1 },
  off: (popping?: boolean) => ({ opacity: 0, transition: { duration: popping ? 0 : 0.2 } }),
};

type Hint = "receipt" | "odometer" | null;
type Stage = "pick" | "crop" | "photo" | "scanning" | "receipt" | "odometer" | "other" | "error";

const EASE = [0.2, 0.8, 0.2, 1] as const;
export const LABEL = "px-1 pb-2 pt-6 text-[13px] font-bold uppercase tracking-wide text-[var(--sw-muted)]";

/** A photo to show, with its shape so the card can be laid out before it loads. */
interface Photo {
  dataUrl: string;
  aspect: number;
}

/**
 * Shrink a photo before upload: longest side 1600px, JPEG 0.7 (most receipts
 * land at 150–300 KB). Still over 1 MB (a long, busy receipt)? Once more at
 * 1280px, 0.6. The server takes at most 1.5 MB and 250 MB per person.
 */
async function prepare(file: File): Promise<Photo & { base64: string }> {
  const bitmap = await createImageBitmap(file);
  const encode = (edge: number, quality: number) => {
    const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", quality);
  };
  let dataUrl = encode(1600, 0.7);
  if (((dataUrl.length - dataUrl.indexOf(",") - 1) * 3) / 4 > 1024 * 1024) dataUrl = encode(1280, 0.6);
  const aspect = bitmap.width / bitmap.height;
  bitmap.close();
  return { dataUrl, aspect, base64: dataUrl.slice(dataUrl.indexOf(",") + 1) };
}

export function Segmented<T extends string>({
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
            className={cn("relative flex h-10 items-center justify-center gap-1.5 rounded-full text-[15px] font-bold", on ? "text-[var(--sw-on-main)]" : "text-[var(--sw-muted)]")}
          >
            {on && (
              <motion.span layoutId={`seg-${id}`} transition={{ type: "spring", stiffness: 500, damping: 40 }} className="absolute inset-0 rounded-full bg-[var(--sw-main)]" />
            )}
            {o.Icon && <o.Icon className="relative h-4 w-4" />}
            <span className="relative">{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/** The light that moves down the card while it is read. Transform only, so it costs nothing to run. */
function Sweep() {
  return (
    <motion.span
      className="absolute inset-0"
      initial={{ y: "-40%" }}
      animate={{ y: "100%" }}
      transition={{ duration: 1.5, repeat: Infinity, repeatDelay: 0.5, ease: "easeInOut" }}
      data-sweep
      aria-hidden
    >
      <span className="absolute inset-x-0 top-0 block h-[40%] bg-gradient-to-b from-transparent via-[rgba(143,245,210,0.55)] to-transparent" />
    </motion.span>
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
  const [photo, setPhoto] = React.useState<Photo | null>(null);
  const image = photo?.dataUrl ?? null;
  const [result, setResult] = React.useState<ScanResult | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  // receipt answers
  const [mode, setMode] = React.useState<"items" | "total">("items");
  const [include, setInclude] = React.useState({ tax: true, service: true, discount: true, tip: true });
  const [saving, setSaving] = React.useState(false);
  const [base64, setBase64] = React.useState<string | null>(null);
  /** The live camera couldn't open: the system camera and picker instead (RS-6). */
  const [noLiveCamera, setNoLiveCamera] = React.useState(false);
  /** The last live capture, so its crop can be adjusted. */
  const [capture, setCapture] = React.useState<Capture | null>(null);
  /** A live capture on its way out of the frame (LS-6). */
  const [pop, setPop] = React.useState<Snap | null>(null);
  /** The photo on show is a quick preview; the full-size one is still being made. */
  const [developing, setDeveloping] = React.useState(false);
  const cardRef = React.useRef<HTMLDivElement>(null);
  /** Goes up whenever the photo is dropped or replaced, so late work on an old one is ignored. */
  const job = React.useRef(0);
  const reduced = useReducedMotion();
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

  /** Back to the camera (or the picker), dropping the photo. */
  const retake = () => {
    job.current++;
    setPop(null);
    setDeveloping(false);
    setStage("pick");
  };

  React.useEffect(() => {
    job.current++;
    setPop(null);
    setDeveloping(false);
    if (!open) return;
    setStage("pick");
    setNoLiveCamera(false);
    setCapture(null);
    setPhoto(null);
    setResult(null);
    setError(null);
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
  const run = async (file: File | undefined, from: Capture | null = null) => {
    if (!file) return;
    const mine = ++job.current;
    setCapture(from);
    setError(null);
    try {
      const { base64: b64, ...shown } = await prepare(file);
      if (job.current !== mine) return;
      setPhoto(shown);
      setBase64(b64);
      setResult(null);
      setDeveloping(false);
      setStage("photo");
    } catch (err) {
      if (job.current !== mine) return;
      setDeveloping(false);
      setError(err instanceof Error ? err.message : "Couldn't open that photo");
      setStage("error");
    } finally {
      if (camRef.current) camRef.current.value = "";
      if (libRef.current) libRef.current.value = "";
    }
  };

  /** The live camera took one: show the quick crop at once and fly it into place. */
  const snapped = (snap: Snap) => {
    job.current++;
    setCapture(null);
    setBase64(null);
    setResult(null);
    setError(null);
    setPhoto({ dataUrl: snap.preview.toDataURL("image/jpeg", 0.8), aspect: snap.preview.width / snap.preview.height });
    setDeveloping(true);
    setPop(snap);
    setStage("photo");
  };

  /** The card has landed: now make the full-size photo, which would have made the animation stutter. */
  const landed = async (snap: Snap) => {
    setPop(null);
    const mine = job.current;
    // Let the landed card paint first.
    await new Promise((r) => window.setTimeout(r, 32));
    if (job.current !== mine) return;
    try {
      const c = await developSnap(snap);
      if (job.current === mine) await run(c.file, c);
    } catch (err) {
      if (job.current !== mine) return;
      setDeveloping(false);
      setError(err instanceof Error ? err.message : "Couldn't open that photo");
      setStage("error");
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
    const mine = job.current;
    setError(null);
    try {
      setStage("scanning");
      const r = await onScan(base64, "image/jpeg", hint === "auto" ? null : hint);
      if (job.current !== mine) return;
      setResult(r);
      if (r.kind === "receipt" && r.receipt) {
        const rc = r.receipt;
        setMode(rc.items.length > 1 ? "items" : "total");
        setInclude({ tax: !!rc.taxCents, service: !!rc.serviceCents, discount: !!rc.discountCents, tip: !!rc.tipCents });
        setStage("receipt");
      } else if (r.kind === "odometer" && r.odometer) {
        setStage("odometer");
      } else setStage("other");
    } catch (err) {
      if (job.current !== mine) return;
      setError(err instanceof Error ? err.message : "Couldn't read that photo");
      setStage("error");
    } finally {
      if (camRef.current) camRef.current.value = "";
      if (libRef.current) libRef.current.value = "";
    }
  };

  const rc = result?.receipt ?? null;
  const cur = rc?.currency || currency;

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

          {/* While a capture flies out, the camera under it goes at once; it is covered. */}
          <AnimatePresence mode="wait" custom={!!pop}>
            {/* 1 · Pick */}
            {stage === "pick" && !noLiveCamera && !initialFile && (
              <motion.div
                key="live"
                className="flex min-h-0 flex-1 flex-col bg-black text-white"
                variants={LIVE}
                initial="off"
                animate="on"
                exit="off"
              >
                <header className="absolute inset-x-0 top-0 z-10 flex items-center gap-3 px-4 pt-[max(12px,env(safe-area-inset-top))]">
                  <button type="button" aria-label="Close" onClick={onClose} className="flex h-11 w-11 items-center justify-center rounded-full bg-black/60 text-white">
                    <X className="h-6 w-6" />
                  </button>
                </header>
                <LiveCamera
                  onSnap={snapped}
                  onUnavailable={() => setNoLiveCamera(true)}
                  onLibrary={() => libRef.current?.click()}
                />
              </motion.div>
            )}

            {stage === "crop" && capture && (
              <motion.div key="crop" className="flex min-h-0 flex-1 flex-col bg-black text-white" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                {header("Adjust crop", () => setStage("photo"))}
                <CropEditor capture={capture} onCancel={() => setStage("photo")} onDone={(file) => void run(file, capture)} />
              </motion.div>
            )}

            {stage === "pick" && (noLiveCamera || !!initialFile) && (
              <motion.div key="pick" className="flex min-h-0 flex-1 flex-col" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                {header("Scan")}
                <div className="mx-auto flex w-full max-w-[480px] flex-1 flex-col px-5">
                  <div className="relative mt-4 flex flex-1 flex-col items-center justify-center overflow-hidden rounded-[28px] bg-[var(--sw-bg-2)]">
                    <motion.span
                      animate={{ y: reduced ? 0 : [0, -6, 0] }}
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
                      className="flex h-14 flex-1 items-center justify-center gap-2 rounded-full bg-[var(--sw-main)] text-[17px] font-bold text-[var(--sw-on-main)]"
                    >
                      <Camera className="h-5 w-5" /> Take photo
                    </button>
                  </div>
                </div>
              </motion.div>
            )}

            {/* 1b · Photo taken: attach it, read it, or keep it for later.
                2 · Reading it: the same card stays where it is and the light passes over it. */}
            {(stage === "photo" || stage === "scanning") && photo && (
              <motion.div key="photo" className="flex min-h-0 flex-1 flex-col" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                {header("Receipt", retake)}
                <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-6">
                  <div
                    ref={cardRef}
                    className={cn("relative overflow-hidden", CARD_SHADOW, pop && !reduced && "invisible")}
                    style={{ width: `min(100%, 340px, ${50 * photo.aspect}vh)`, aspectRatio: photo.aspect, borderRadius: CARD_RADIUS }}
                    data-card
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={photo.dataUrl} alt="Receipt" className="block h-full w-full" />
                    {stage === "scanning" && !reduced && <Sweep />}
                  </div>
                  <div className="mt-3 flex h-11 items-center justify-center">
                    {stage === "scanning" ? (
                      <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex items-center gap-2 text-[17px] font-bold" role="status">
                        <Sparkles className="h-5 w-5 text-[var(--sw-pos)]" /> Reading the receipt…
                      </motion.p>
                    ) : (
                      (capture || developing) && (
                        <button
                          type="button"
                          onClick={() => setStage("crop")}
                          disabled={!capture}
                          className="flex h-11 items-center gap-2 rounded-full bg-[var(--sw-bg-2)] px-4 text-[14px] font-bold"
                        >
                          <Crop className="h-4 w-4" /> Adjust crop
                        </button>
                      )
                    )}
                  </div>
                  {error && <p className="mt-3 text-center text-[13px] text-[var(--sw-err-fg)]">{error}</p>}
                </div>
                <div className={cn("shrink-0 space-y-2 px-5 pb-[max(16px,env(safe-area-inset-bottom))] pt-3 transition-opacity duration-200", stage === "scanning" && "invisible opacity-0")}>
                  <div className="mx-auto max-w-[480px] space-y-2">
                    <button
                      type="button"
                      onClick={() => void analyse()}
                      disabled={saving || developing}
                      className="flex h-14 w-full items-center justify-center gap-2 rounded-full bg-[var(--sw-main)] text-[17px] font-bold text-[var(--sw-on-main)] disabled:opacity-50"
                    >
                      <Sparkles className="h-5 w-5" /> Read with AI
                    </button>
                    {onAttach && (
                      <button
                        type="button"
                        onClick={() => void attach()}
                        disabled={saving || developing}
                        className="flex h-14 w-full items-center justify-center gap-2 rounded-full bg-[var(--sw-bg-2)] text-[17px] font-bold disabled:opacity-50"
                      >
                        <Paperclip className="h-5 w-5" /> {saving ? "Attaching…" : "Just attach it"}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void saveLater(true)}
                      disabled={saving || developing}
                      className="flex h-11 w-full items-center justify-center text-[15px] font-bold text-[var(--sw-pos)] disabled:opacity-50"
                    >
                      Split later · save to Bills
                    </button>
                  </div>
                </div>
              </motion.div>
            )}

            {/* 3a · Receipt */}
            {stage === "receipt" && rc && (
              <motion.div key="receipt" className="flex min-h-0 flex-1 flex-col" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                {header("Receipt", retake)}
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
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            transition={{ duration: 0.3, delay: reduced ? 0 : 0.1 + i * 0.05 }}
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
                    className="mx-auto flex h-12 w-full max-w-[520px] items-center justify-center rounded-full bg-[var(--sw-main)] text-[17px] font-bold text-[var(--sw-on-main)]"
                  >
                    Continue to split
                  </button>
                  {laterButton}
                  {error && <p className="text-center text-[13px] text-[var(--sw-err-fg)]">{error}</p>}
                </div>
              </motion.div>
            )}

            {/* 3b · Odometer (hidden: only when the AI finds one in the photo) */}
            {stage === "odometer" && result?.odometer && (
              <motion.div key="odo" className="flex min-h-0 flex-1 flex-col" initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }}>
                {header("Trip", retake)}
                <OdometerTrip
                  odometer={result.odometer}
                  currency={currency}
                  onTrip={onTrip}
                  footer={
                    <>
                      {laterButton}
                      {error && <p className="text-center text-[13px] text-[var(--sw-err-fg)]">{error}</p>}
                    </>
                  }
                />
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
                  <button type="button" onClick={retake} className="mt-6 flex h-12 items-center gap-2 rounded-full bg-[var(--sw-main)] px-6 text-[17px] font-bold text-[var(--sw-on-main)]">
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
          {pop && <ReceiptPop snap={pop} slot={cardRef} onDone={() => void landed(pop)} />}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
