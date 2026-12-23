"use client";

import * as React from "react";
import { motion } from "framer-motion";
import { Car, Fuel, Gauge } from "lucide-react";
import type { SplitScanOdometer } from "@saas/contracts/splits";
import { CURRENCIES, formatCents } from "@/lib/splits-format";
import { cn } from "@/lib/cn";
import { LABEL, Segmented, type TripChoice } from "./scan-sheet";

const FIELD = "h-12 w-full rounded-2xl bg-[var(--sw-bg-2)] px-4 text-[17px] tabular-nums outline-none placeholder:text-[var(--sw-muted)]";
const num = (s: string) => s.replace(/[^0-9.]/g, "");
const RATE_KEY = "spliteco.tripRate";
const FUEL_PRICE_KEY = "spliteco.fuelPrice";

function stored(key: string): string {
  try {
    return window.localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

/** Distance per litre (or per kWh) from what the cluster shows, in the trip's unit. */
function perUnitOfFuel(e: SplitScanOdometer["economy"], unit: "km" | "mi"): string {
  if (!e) return "";
  let v: number | null = null;
  if (e.unit === "km/l" || e.unit === "km/kWh") v = e.value;
  else if (e.unit === "l/100km" || e.unit === "kWh/100km") v = e.value > 0 ? 100 / e.value : null;
  else if (e.unit === "mpg") v = e.value * 0.425144; // km per litre
  else if (e.unit === "mi/kWh") v = e.value * 1.609344;
  if (v === null) return "";
  if (unit === "mi") v = v / 1.609344;
  return String(Math.round(v * 10) / 10);
}

function vehicleLabel(v: SplitScanOdometer["vehicle"]): string {
  if (!v) return "";
  return [v.make, v.model].filter(Boolean).join(" ");
}

/**
 * The odometer page: everything the AI read from the cluster, all editable —
 * the vehicle, the ODO reading, the trip meter, which way to work out the
 * distance, and the cost from a rate or from fuel price and economy.
 */
export function OdometerTrip({
  odometer,
  currency,
  onTrip,
  footer,
}: {
  odometer: SplitScanOdometer;
  currency: string;
  onTrip: (choice: TripChoice) => void;
  footer?: React.ReactNode;
}) {
  const trips = odometer.trips ?? [];
  const isEv = odometer.vehicle?.fuel === "electric";
  const [unit, setUnit] = React.useState<"km" | "mi">(odometer.unit);
  const [vehicle, setVehicle] = React.useState(vehicleLabel(odometer.vehicle));
  const [vehicleType, setVehicleType] = React.useState(odometer.vehicle?.type ?? "");
  const [odo, setOdo] = React.useState(odometer.reading !== null ? String(odometer.reading) : "");
  const [method, setMethod] = React.useState<"trip" | "readings">(trips.length > 0 ? "trip" : "readings");
  const [tripIndex, setTripIndex] = React.useState(0);
  const [tripValue, setTripValue] = React.useState(trips[0] ? String(trips[0].value) : "");
  const [readingIs, setReadingIs] = React.useState<"end" | "start">("end");
  const [other, setOther] = React.useState("");
  const [costBy, setCostBy] = React.useState<"rate" | "fuel">(odometer.economy ? "fuel" : "rate");
  const [rate, setRate] = React.useState(() => stored(RATE_KEY));
  const [fuelPrice, setFuelPrice] = React.useState(() => stored(FUEL_PRICE_KEY));
  const [economy, setEconomy] = React.useState(perUnitOfFuel(odometer.economy ?? null, odometer.unit));
  const [from, setFrom] = React.useState("");
  const [to, setTo] = React.useState("");

  const symbol = CURRENCIES.find((c) => c.code === currency)?.symbol ?? currency;
  const a = Number(odo) || 0;
  const b = Number(other) || 0;
  const start = readingIs === "end" ? b : a;
  const end = readingIs === "end" ? a : b;
  const distance =
    method === "trip" ? Math.max(0, Math.round((Number(tripValue) || 0) * 10) / 10) : Math.max(0, Math.round((end - start) * 10) / 10);
  // Cost per distance unit, in cents: a rate, or fuel price ÷ distance per litre (kWh).
  const perUnitCents =
    costBy === "rate"
      ? Math.round((Number(rate) || 0) * 100)
      : Number(economy) > 0
        ? Math.round(((Number(fuelPrice) || 0) * 100) / Number(economy))
        : 0;
  const tripCents = Math.round(distance * perUnitCents);
  const ready = distance > 0 && perUnitCents > 0;
  const fuelWord = isEv ? "kWh" : unit === "mi" ? "litre" : "litre";

  const submit = () => {
    try {
      if (costBy === "rate") window.localStorage.setItem(RATE_KEY, rate);
      else window.localStorage.setItem(FUEL_PRICE_KEY, fuelPrice);
    } catch {
      /* storage blocked */
    }
    const route = from && to ? `${from} → ${to}` : from || to;
    const trip = trips[tripIndex];
    const economyNote = odometer.economy ? `${odometer.economy.value} ${odometer.economy.unit}` : null;
    // The expense note: everything read from the dashboard and how the amount
    // was worked out, one line each, so the group can check it.
    const lines = [
      "Drive split from an odometer photo",
      vehicle && `Vehicle: ${vehicle}${vehicleType ? ` (${vehicleType})` : ""}${odometer.vehicle?.fuel ? `, ${odometer.vehicle.fuel}` : ""}`,
      odo && `ODO: ${odo} ${unit}`,
      method === "trip"
        ? `Distance: ${distance} ${unit} from trip meter${trip?.label ? ` ${trip.label}` : ""}`
        : `Distance: ${distance} ${unit} (ODO ${start} → ${end})`,
      method === "readings" && trips.length > 0 && `Trip meters shown: ${trips.map((t) => `${t.label ?? "Trip"} ${t.value}`).join(", ")}`,
      costBy === "rate"
        ? `Cost: ${symbol}${(perUnitCents / 100).toFixed(2)} per ${unit} × ${distance} ${unit} = ${formatCents(tripCents, currency)}`
        : `Cost: ${symbol}${fuelPrice}/${fuelWord} ÷ ${economy} ${unit}/${fuelWord} × ${distance} ${unit} = ${formatCents(tripCents, currency)}`,
      odometer.fuelLevelPercent != null && `${isEv ? "Charge" : "Fuel"} at the photo: ${Math.round(odometer.fuelLevelPercent)}%`,
      odometer.rangeRemaining != null && `Range left: ${odometer.rangeRemaining} ${unit}`,
      economyNote && `Economy on the dashboard: ${economyNote}`,
      route && `Route: ${route}`,
    ].filter(Boolean) as string[];
    onTrip({
      description: route ? `Drive · ${route}` : `Drive${vehicle ? ` · ${vehicle}` : ""} · ${distance} ${unit}`,
      amountCents: tripCents,
      distance,
      unit,
      notes: lines.join("\n"),
    });
  };

  return (
    <>
      <div className="mx-auto w-full max-w-[520px] min-h-0 flex-1 overflow-y-auto px-4 pb-6">
        {/* What the photo shows */}
        <div className="flex flex-col items-center rounded-[24px] bg-[var(--sw-bg-2)] px-4 py-5 text-center">
          <Gauge className="h-8 w-8 text-[var(--sw-pos)]" />
          <p className="mt-2 text-[13px] text-[var(--sw-muted)]">Odometer (ODO)</p>
          <input
            inputMode="decimal"
            value={odo}
            onChange={(e) => setOdo(num(e.target.value))}
            placeholder="—"
            aria-label="Odometer reading"
            className="w-full bg-transparent text-center text-[34px] font-bold tabular-nums tracking-wider outline-none placeholder:text-[var(--sw-muted)]"
          />
          <div className="mt-1 w-40">
            <Segmented id="unit" value={unit} onChange={setUnit} options={[{ id: "km", label: "km" }, { id: "mi", label: "mi" }]} />
          </div>
          {(odometer.fuelLevelPercent != null || odometer.rangeRemaining != null || odometer.economy) && (
            <div className="mt-3 flex flex-wrap justify-center gap-2 text-[13px]">
              {odometer.fuelLevelPercent != null && (
                <span className="flex items-center gap-1 rounded-full bg-[var(--sw-bg)] px-3 py-1">
                  <Fuel className="h-3.5 w-3.5" /> {Math.round(odometer.fuelLevelPercent)}% {isEv ? "charge" : "fuel"}
                </span>
              )}
              {odometer.rangeRemaining != null && (
                <span className="rounded-full bg-[var(--sw-bg)] px-3 py-1">
                  {odometer.rangeRemaining} {unit} range
                </span>
              )}
              {odometer.economy && (
                <span className="rounded-full bg-[var(--sw-bg)] px-3 py-1">
                  {odometer.economy.value} {odometer.economy.unit}
                </span>
              )}
            </div>
          )}
        </div>

        <p className={LABEL}>Vehicle</p>
        <div className="flex items-center gap-2 rounded-2xl bg-[var(--sw-bg-2)] px-4">
          <Car className="h-5 w-5 shrink-0 text-[var(--sw-muted)]" />
          <input
            value={vehicle}
            onChange={(e) => setVehicle(e.target.value)}
            placeholder="e.g. Maruti Swift"
            className="h-12 min-w-0 flex-1 bg-transparent text-[17px] outline-none placeholder:text-[var(--sw-muted)]"
          />
          <select
            value={vehicleType}
            onChange={(e) => setVehicleType(e.target.value)}
            aria-label="Vehicle type"
            className="bg-transparent text-[15px] text-[var(--sw-muted)] outline-none"
          >
            <option value="">Type</option>
            <option value="car">Car</option>
            <option value="motorbike">Motorbike</option>
            <option value="scooter">Scooter</option>
            <option value="auto">Auto</option>
            <option value="truck">Truck</option>
            <option value="other">Other</option>
          </select>
        </div>

        <p className={LABEL}>Distance from</p>
        <Segmented
          id="method"
          value={method}
          onChange={setMethod}
          options={[
            { id: "trip", label: "Trip meter" },
            { id: "readings", label: "Two ODO readings" },
          ]}
        />

        {method === "trip" ? (
          <>
            {trips.length > 1 && (
              <div className="mt-3 flex gap-2">
                {trips.map((t, i) => (
                  <button
                    key={`${t.label}-${i}`}
                    type="button"
                    onClick={() => {
                      setTripIndex(i);
                      setTripValue(String(t.value));
                    }}
                    className={cn(
                      "rounded-full px-3 py-1.5 text-[14px] font-bold",
                      i === tripIndex ? "bg-[var(--sw-main)] text-[var(--sw-on-main)]" : "bg-[var(--sw-bg-2)] text-[var(--sw-muted)]",
                    )}
                  >
                    {t.label ?? `Trip ${i + 1}`} · {t.value}
                  </button>
                ))}
              </div>
            )}
            <p className="px-1 pb-2 pt-3 text-[13px] text-[var(--sw-muted)]">
              {trips.length > 0 ? "Trip meter on the photo. Reset it when the drive starts and this is the distance." : "Type the trip meter reading for this drive."}
            </p>
            <input inputMode="decimal" value={tripValue} onChange={(e) => setTripValue(num(e.target.value))} placeholder="e.g. 182.4" aria-label="Trip meter" className={FIELD} />
          </>
        ) : (
          <>
            <p className={LABEL}>The ODO on the photo is the</p>
            <Segmented
              id="which"
              value={readingIs}
              onChange={setReadingIs}
              options={[
                { id: "start", label: "Start" },
                { id: "end", label: "End" },
              ]}
            />
            <p className={LABEL}>{readingIs === "end" ? "ODO at the start" : "ODO at the end"}</p>
            <input inputMode="decimal" value={other} onChange={(e) => setOther(num(e.target.value))} placeholder={readingIs === "end" ? "e.g. 24210" : "e.g. 24380"} className={FIELD} />
            {b > 0 && end <= start && <p className="pt-2 text-[13px] text-[var(--sw-err-fg)]">The end reading should be higher than the start.</p>}
          </>
        )}

        <p className={LABEL}>Cost</p>
        <Segmented
          id="cost"
          value={costBy}
          onChange={setCostBy}
          options={[
            { id: "fuel", label: isEv ? "Charge price" : "Fuel price" },
            { id: "rate", label: `Rate per ${unit}` },
          ]}
        />
        <div className="mt-3 overflow-hidden rounded-2xl bg-[var(--sw-bg-2)]">
          {costBy === "rate" ? (
            <label className="flex items-center gap-3 px-4 py-3">
              <span className="flex-1 text-[15px] text-[var(--sw-muted)]">Cost per {unit}</span>
              <span className="text-[17px] text-[var(--sw-muted)]">{symbol}</span>
              <input inputMode="decimal" value={rate} onChange={(e) => setRate(num(e.target.value))} placeholder="0.00" className="w-24 bg-transparent text-right text-[17px] tabular-nums outline-none placeholder:text-[var(--sw-muted)]" />
            </label>
          ) : (
            <>
              <label className="flex items-center gap-3 border-b border-[var(--sw-line)] px-4 py-3">
                <span className="flex-1 text-[15px] text-[var(--sw-muted)]">Price per {fuelWord}</span>
                <span className="text-[17px] text-[var(--sw-muted)]">{symbol}</span>
                <input inputMode="decimal" value={fuelPrice} onChange={(e) => setFuelPrice(num(e.target.value))} placeholder="0.00" className="w-24 bg-transparent text-right text-[17px] tabular-nums outline-none placeholder:text-[var(--sw-muted)]" />
              </label>
              <label className="flex items-center gap-3 px-4 py-3">
                <span className="flex-1 text-[15px] text-[var(--sw-muted)]">
                  Economy ({unit}/{fuelWord}){odometer.economy ? " · from the cluster" : ""}
                </span>
                <input inputMode="decimal" value={economy} onChange={(e) => setEconomy(num(e.target.value))} placeholder="e.g. 18" className="w-24 bg-transparent text-right text-[17px] tabular-nums outline-none placeholder:text-[var(--sw-muted)]" />
              </label>
            </>
          )}
        </div>

        <p className={LABEL}>Route (optional)</p>
        <div className="overflow-hidden rounded-2xl bg-[var(--sw-bg-2)]">
          <label className="flex items-center gap-3 border-b border-[var(--sw-line)] px-4 py-3">
            <span className="w-14 text-[15px] text-[var(--sw-muted)]">From</span>
            <input value={from} onChange={(e) => setFrom(e.target.value)} placeholder="Starting point" className="min-w-0 flex-1 bg-transparent text-[17px] outline-none placeholder:text-[var(--sw-muted)]" />
          </label>
          <label className="flex items-center gap-3 px-4 py-3">
            <span className="w-14 text-[15px] text-[var(--sw-muted)]">To</span>
            <input value={to} onChange={(e) => setTo(e.target.value)} placeholder="Destination" className="min-w-0 flex-1 bg-transparent text-[17px] outline-none placeholder:text-[var(--sw-muted)]" />
          </label>
        </div>

        <motion.div layout className="mt-5 flex items-center justify-between rounded-2xl border border-[var(--sw-line)] px-4 py-3">
          <span>
            <span className="block text-[13px] text-[var(--sw-muted)]">Distance</span>
            <span className="text-[20px] font-bold tabular-nums">
              {distance} {unit}
            </span>
          </span>
          <span className="text-center">
            <span className="block text-[13px] text-[var(--sw-muted)]">Per {unit}</span>
            <span className="text-[15px] tabular-nums">{formatCents(perUnitCents, currency)}</span>
          </span>
          <span className="text-right">
            <span className="block text-[13px] text-[var(--sw-muted)]">Trip cost</span>
            <span className="text-[20px] font-bold tabular-nums text-[var(--sw-pos)]">{formatCents(tripCents, currency)}</span>
          </span>
        </motion.div>
      </div>
      <div className="shrink-0 border-t border-[var(--sw-line)] px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-3">
        <button
          type="button"
          disabled={!ready}
          onClick={submit}
          className="mx-auto flex h-12 w-full max-w-[520px] items-center justify-center rounded-full bg-[var(--sw-main)] text-[17px] font-bold text-[var(--sw-on-main)] disabled:opacity-40"
        >
          Continue to split
        </button>
        {footer}
      </div>
    </>
  );
}
