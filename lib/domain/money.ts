/**
 * Rupiah selalu bilangan bulat (tanpa pecahan). Ditampilkan dengan pemisah ribuan titik.
 */

export function formatNumber(n: number): string {
  return String(Math.round(Math.abs(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

/** `rp(1250000)` → "Rp 1.250.000"; negatif memakai tanda minus tipografis. */
export function rp(n: number): string {
  return (n < 0 ? "−" : "") + "Rp " + formatNumber(n);
}

/**
 * Membaca masukan nominal pengguna: "150000", "150.000", "Rp 1.250.000", "1,5".
 * Mengembalikan NaN bila bukan angka.
 */
export function parseAmount(v: unknown): number {
  let s = String(v ?? "").trim().replace(/rp/i, "").replace(/\s/g, "");
  if (!s) return NaN;
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, "").replace(",", ".");
  else s = s.replace(",", ".");
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
}

export const clamp = (n: number, min: number, max: number): number => Math.max(min, Math.min(max, n));
