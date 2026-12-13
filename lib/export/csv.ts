/**
 * CSV (RFC 4180) untuk ekspor: UTF-8 dengan BOM (Excel membaca teks Indonesia dengan benar), pemisah koma, CRLF,
 * kutip ganda untuk sel yang berisi koma/kutip/baris baru. Sel teks yang diawali = + - @ (atau tab/CR) diberi awalan '
 * agar tidak dieksekusi sebagai rumus saat dibuka di Excel/Sheets. Angka (number) tidak pernah diubah.
 */
export type Cell = string | number | boolean | null | undefined;

const FORMULA_START = /^[=+\-@\t\r]/;

/** Awali teks berbahaya dengan '. Hanya untuk teks; angka dibiarkan. */
export function guardText(s: string): string {
  return FORMULA_START.test(s) ? "'" + s : s;
}

export function csvCell(v: Cell): string {
  if (v === null || v === undefined) return "";
  let s: string;
  if (typeof v === "number") s = Number.isFinite(v) ? String(v) : "";
  else if (typeof v === "boolean") s = v ? "true" : "false";
  else s = guardText(v);
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

export function toCsv(columns: readonly string[], rows: readonly (readonly Cell[])[]): string {
  const lines = [columns.map(csvCell).join(",")];
  for (const r of rows) lines.push(r.map(csvCell).join(","));
  return "\uFEFF" + lines.join("\r\n") + "\r\n";
}
