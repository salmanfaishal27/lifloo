/**
 * Rupiah selalu bilangan bulat (tanpa pecahan). Shown with comma thousands separators.
 */

export function formatNumber(n: number): string {
  return String(Math.round(Math.abs(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** `rp(1250000)` → "Rp 1,250,000"; negatif memakai tanda minus tipografis. */
export function rp(n: number): string {
  return (n < 0 ? "−" : "") + "Rp " + formatNumber(n);
}

/**
 * Parses user-entered amounts: "150000", "150,000", "150.000", "Rp 1.250.000", "25rb", "1,5jt", "1500.5".
 * Mengembalikan NaN bila bukan angka.
 */
export function parseAmount(v: unknown): number {
  let s = String(v ?? "").toLowerCase().replace(/rp\.?/, "").replace(/\s/g, "");
  if (!s) return NaN;
  const unit = /(rb|ribu|k|jt|juta)$/.exec(s)?.[1];
  if (unit) {
    const n = s.slice(0, -unit.length).replace(",", ".");
    return /^-?\d+(\.\d+)?$/.test(n) ? Math.round(Number(n) * (unit[0] === "j" ? 1_000_000 : 1_000)) : NaN;
  }
  // shortcut: titik + tepat 3 digit selalu dibaca ribuan (gaya Indonesia), jadi "1.125" = 1125; parser terpisah bila goal/health butuh 3 desimal.
  if (/^-?[1-9]\d{0,2}(\.\d{3})+(,\d{1,2})?$/.test(s)) s = s.replace(/\./g, "").replace(",", ".");
  else if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, "");
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
}

export const clamp = (n: number, min: number, max: number): number => Math.max(min, Math.min(max, n));
