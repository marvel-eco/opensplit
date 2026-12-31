import QRCode from "qrcode";
import type { SplitPairSum, SplitPaymentRequestKind } from "@saas/contracts/splits";
import { formatCents } from "@/lib/splits-format";
import { expensesLine, firstName, sumLines } from "@/lib/payment-request";
import { upiLink } from "@/lib/upi";

/**
 * The picture of a payment request (PQ-3): 1080 px wide and always light, so
 * it reads the same in any chat. It holds the total, the expenses, how it adds
 * up, and, when they owe you, a QR code and the UPI ID. Nothing else.
 *
 * `layoutCard` decides where everything goes and only measures text;
 * `drawCard` paints that. The first can be tested without a screen.
 */
export interface CardInput {
  kind: SplitPaymentRequestKind;
  amountCents: number;
  sum: SplitPairSum;
  from: string;
  to: string;
  /** Where to pay; no code and no ID on the card without one. */
  upiId: string | null;
  at: Date;
}

export const CARD_WIDTH = 1080;
const PAD = 72;
const FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Display", system-ui, Roboto, "Helvetica Neue", Arial, sans-serif';
const INK = "#14161a";
const MUTED = "#5b6270";
const LINE = "#e3e6eb";

export type CardOp =
  | { op: "text"; text: string; x: number; y: number; size: number; weight: 400 | 600 | 700; color: string; align: "left" | "right" | "center" }
  | { op: "box"; x: number; y: number; w: number; h: number; radius: number; color: string }
  | { op: "logo"; x: number; y: number; size: number }
  | { op: "qr"; x: number; y: number; size: number; payload: string };

/** Width of `text` in px at a size and weight. */
export type Measure = (text: string, size: number, weight: 400 | 600 | 700) => number;

export interface CardLayout {
  width: number;
  height: number;
  ops: CardOp[];
}

/** Cut to fit, with an ellipsis. */
function fit(text: string, max: number, size: number, weight: 400 | 600 | 700, measure: Measure): string {
  if (measure(text, size, weight) <= max) return text;
  const chars = [...text];
  while (chars.length > 1 && measure(`${chars.join("").trimEnd()}…`, size, weight) > max) chars.pop();
  return `${chars.join("").trimEnd()}…`;
}

/** The largest size, from `size` down, at which the text fits; an amount is never cut. */
function shrink(text: string, max: number, size: number, weight: 400 | 600 | 700, measure: Measure): number {
  let s = size;
  while (s > 40 && measure(text, s, weight) > max) s -= 4;
  return s;
}

export function layoutCard(input: CardInput, measure: Measure): CardLayout {
  const { kind, amountCents, sum, upiId, at } = input;
  const from = firstName(input.from);
  const to = firstName(input.to);
  const ops: CardOp[] = [];
  const inner = CARD_WIDTH - PAD * 2;
  const right = CARD_WIDTH - PAD;
  const text = (t: string, x: number, y: number, size: number, weight: 400 | 600 | 700, color = INK, align: "left" | "right" | "center" = "left") =>
    ops.push({ op: "text", text: t, x, y, size, weight, color, align });

  // `y` is the baseline of what comes next.
  ops.push({ op: "logo", x: PAD, y: PAD, size: 64 });
  text("SplitEco", PAD + 84, PAD + 45, 38, 700);

  let y = PAD + 64 + 92;
  text(fit(kind === "ask" ? `${to} owes ${from}` : `${from} sent ${to}`, inner, 46, 600, measure), PAD, y, 46, 600, MUTED);
  const amount = formatCents(amountCents, sum.currency);
  const size = shrink(amount, inner, 132, 700, measure);
  y += size + 4;
  text(amount, PAD, y, size, 700);
  y += 72;
  text(fit(expensesLine(sum), inner, 38, 400, measure), PAD, y, 38, 400, MUTED);
  const places = [...sum.groups, ...(sum.withoutGroup ? ["No group"] : [])].join(", ");
  if (places) {
    y += 52;
    text(fit(places, inner, 38, 400, measure), PAD, y, 38, 400, MUTED);
  }

  y += 56;
  for (const l of sumLines({ kind, amountCents, sum, from: input.from, to: input.to })) {
    if (l.total) {
      ops.push({ op: "box", x: PAD, y: y + 24, w: inner, h: 3, radius: 0, color: LINE });
      y += 38;
    }
    y += 58;
    const weight = l.total ? 700 : 400;
    text(l.value, right, y, 42, weight, INK, "right");
    text(fit(l.label, inner - measure(l.value, 42, weight) - 32, 42, weight, measure), PAD, y, 42, weight);
  }

  if (kind === "ask" && upiId && sum.currency === "INR") {
    y += 64;
    const qr = 340;
    const h = qr + 64;
    ops.push({ op: "box", x: PAD, y, w: inner, h, radius: 40, color: "#f4f5f7" });
    ops.push({ op: "box", x: PAD + 32, y: y + 32, w: qr, h: qr, radius: 24, color: "#ffffff" });
    ops.push({ op: "qr", x: PAD + 52, y: y + 52, size: qr - 40, payload: upiLink({ upiId, name: input.from, amountCents, note: "SplitEco" }) });
    const x = PAD + 32 + qr + 40;
    const w = right - 32 - x;
    text("Scan with any UPI app,", x, y + 150, 38, 400, MUTED);
    text("or pay to", x, y + 200, 38, 400, MUTED);
    // A UPI ID has to be read and typed, so it wraps instead of being cut.
    let line = "";
    let ly = y + 262;
    for (const ch of upiId) {
      if (measure(line + ch, 42, 700) > w) {
        text(line, x, ly, 42, 700);
        ly += 50;
        line = "";
      }
      line += ch;
    }
    text(line, x, ly, 42, 700);
    y += h;
  }

  y += 76;
  const when = `${at.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}, ${at.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`;
  text(when, PAD, y, 34, 400, MUTED);
  return { width: CARD_WIDTH, height: Math.round(y + PAD - 12), ops };
}

const fontOf = (size: number, weight: number) => `${weight} ${size}px ${FONT}`;

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/** Paint the card; a PNG, or null where the browser can't draw. */
export async function drawCard(input: CardInput): Promise<Blob | null> {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const measure: Measure = (t, size, weight) => {
    ctx.font = fontOf(size, weight);
    return ctx.measureText(t).width;
  };
  const { width, height, ops } = layoutCard(input, measure);
  canvas.width = width;
  canvas.height = height; // resets the context, so everything below is set again
  const logo = await loadImage("/icons/icon-192.png");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  const rounded = (x: number, y: number, w: number, h: number, r: number) => {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  };
  for (const o of ops) {
    if (o.op === "text") {
      ctx.font = fontOf(o.size, o.weight);
      ctx.fillStyle = o.color;
      ctx.textAlign = o.align;
      ctx.textBaseline = "alphabetic";
      ctx.fillText(o.text, o.x, o.y);
    } else if (o.op === "box") {
      ctx.fillStyle = o.color;
      rounded(o.x, o.y, o.w, o.h, o.radius);
      ctx.fill();
    } else if (o.op === "logo") {
      if (!logo) continue;
      ctx.save();
      rounded(o.x, o.y, o.size, o.size, o.size * 0.24);
      ctx.clip();
      ctx.drawImage(logo, o.x, o.y, o.size, o.size);
      ctx.restore();
    } else {
      const { modules } = QRCode.create(o.payload, { errorCorrectionLevel: "M" });
      // Whole pixels per square, centred: soft edges make a code hard to scan.
      const cell = Math.floor(o.size / modules.size);
      const start = Math.floor((o.size - cell * modules.size) / 2);
      ctx.fillStyle = "#000000";
      for (let r = 0; r < modules.size; r++) {
        for (let c = 0; c < modules.size; c++) if (modules.get(r, c)) ctx.fillRect(o.x + start + c * cell, o.y + start + r * cell, cell, cell);
      }
    }
  }
  return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
}

/** The words that go with the picture. */
export function shareText({ kind, amountCents, currency, to }: { kind: SplitPaymentRequestKind; amountCents: number; currency: string; to: string }): string {
  const money = formatCents(amountCents, currency);
  return kind === "ask"
    ? `Hi ${firstName(to)}, this is ${money} between us. The details are here:`
    : `Hi ${firstName(to)}, I’ve sent you ${money}. Can you confirm it here?`;
}

export const payLinkUrl = (origin: string, code: string): string => `${origin}/pay/${code}`;
