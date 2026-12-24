/**
 * Country codes for the mobile number field (epic phone-sign-in, PS-10), and
 * how a typed number becomes E.164. India is first and the default: UPI is the
 * app's home ground, and a browser's language says little about its SIM.
 */
export interface PhoneCountry {
  iso: string;
  name: string;
  dial: string;
}

export const DEFAULT_COUNTRY = "IN";

export const PHONE_COUNTRIES: PhoneCountry[] = [
  { iso: "IN", name: "India", dial: "91" },
  { iso: "AU", name: "Australia", dial: "61" },
  { iso: "BH", name: "Bahrain", dial: "973" },
  { iso: "BD", name: "Bangladesh", dial: "880" },
  { iso: "CA", name: "Canada", dial: "1" },
  { iso: "FR", name: "France", dial: "33" },
  { iso: "DE", name: "Germany", dial: "49" },
  { iso: "HK", name: "Hong Kong", dial: "852" },
  { iso: "ID", name: "Indonesia", dial: "62" },
  { iso: "IE", name: "Ireland", dial: "353" },
  { iso: "IT", name: "Italy", dial: "39" },
  { iso: "JP", name: "Japan", dial: "81" },
  { iso: "KW", name: "Kuwait", dial: "965" },
  { iso: "MY", name: "Malaysia", dial: "60" },
  { iso: "NP", name: "Nepal", dial: "977" },
  { iso: "NL", name: "Netherlands", dial: "31" },
  { iso: "NZ", name: "New Zealand", dial: "64" },
  { iso: "OM", name: "Oman", dial: "968" },
  { iso: "PH", name: "Philippines", dial: "63" },
  { iso: "QA", name: "Qatar", dial: "974" },
  { iso: "SA", name: "Saudi Arabia", dial: "966" },
  { iso: "SG", name: "Singapore", dial: "65" },
  { iso: "ZA", name: "South Africa", dial: "27" },
  { iso: "ES", name: "Spain", dial: "34" },
  { iso: "LK", name: "Sri Lanka", dial: "94" },
  { iso: "SE", name: "Sweden", dial: "46" },
  { iso: "CH", name: "Switzerland", dial: "41" },
  { iso: "TH", name: "Thailand", dial: "66" },
  { iso: "AE", name: "United Arab Emirates", dial: "971" },
  { iso: "GB", name: "United Kingdom", dial: "44" },
  { iso: "US", name: "United States", dial: "1" },
];

export function countryOf(iso: string): PhoneCountry {
  return PHONE_COUNTRIES.find((c) => c.iso === iso) ?? PHONE_COUNTRIES[0]!;
}

export function flagOf(iso: string): string {
  return String.fromCodePoint(...[...iso].map((c) => 0x1f1a5 + c.charCodeAt(0)));
}

const strip = (s: string) => s.trim().replace(/[\s\-().]/g, "").replace(/^00/, "+");

/**
 * The number in E.164, or null while it can't be one. A number typed or
 * autofilled with its own "+code" wins over the chosen country.
 */
export function toE164(iso: string, typed: string): string | null {
  const s = strip(typed);
  if (s.startsWith("+")) return /^\+[1-9]\d{7,14}$/.test(s) ? s : null;
  if (!/^\d+$/.test(s)) return null;
  const { dial } = countryOf(iso);
  let national = s.replace(/^0/, "");
  if (dial === "91" || dial === "1") {
    if (national.length === 10 + dial.length && national.startsWith(dial)) national = national.slice(dial.length);
    if (national.length !== 10) return null;
  }
  const e164 = `+${dial}${national}`;
  return national.length >= 6 && e164.length <= 16 ? e164 : null;
}

/** Split a pasted or autofilled "+91 98765 43210" into its country and the rest; null for anything else. */
export function splitInternational(typed: string, currentIso: string): { iso: string; national: string } | null {
  const s = strip(typed);
  if (!/^\+\d{8,}$/.test(s)) return null;
  const hits = PHONE_COUNTRIES.filter((c) => s.startsWith(`+${c.dial}`)).sort((a, b) => b.dial.length - a.dial.length);
  const best = hits.find((c) => c.iso === currentIso && c.dial === hits[0]!.dial) ?? hits[0];
  return best ? { iso: best.iso, national: s.slice(best.dial.length + 1) } : null;
}

/** "+91 98765 43210": your own number, in full, so you can spot a typo. */
export function prettyPhone(e164: string): string {
  const m = e164.match(/^\+91(\d{5})(\d{5})$/);
  if (m) return `+91 ${m[1]} ${m[2]}`;
  const c = PHONE_COUNTRIES.filter((x) => e164.startsWith(`+${x.dial}`)).sort((a, b) => b.dial.length - a.dial.length)[0];
  return c ? `+${c.dial} ${e164.slice(c.dial.length + 1)}` : e164;
}
