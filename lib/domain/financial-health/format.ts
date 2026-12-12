import { formatNumber, rp } from "../money";

/** Persen dari pembilang/penyebut tanpa derau floating-point: kalikan dulu, bagi sekali. */
export function percentOf(num: number, den: number): number {
  return den === 0 ? 0 : (num * 100) / den;
}

/** Pembulatan Rupiah ke kelipatan `step` (bilangan bulat). */
export function roundTo(n: number, step = 1000): number {
  return Math.round(n / step) * step;
}

/** `rpr(1234567)` → "Rp 1,235,000". */
export const rpr = (n: number, step = 1000): string => rp(roundTo(n, step));

/** Persen untuk teks: `pc(12.345, 1)` → "12.3%". */
export function pc(n: number, digits = 0): string {
  return Number.isFinite(n) ? `${n.toFixed(digits)}%` : "–";
}

/** Isi placeholder `{nama}`; yang tidak dikenal dibiarkan apa adanya. */
export function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_m, k: string) => (k in values ? String(values[k]) : `{${k}}`));
}

export { formatNumber, rp };
