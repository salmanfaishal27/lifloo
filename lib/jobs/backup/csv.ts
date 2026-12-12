import { TABLES, type TableName } from "../tables";
import type { Row } from "../types";
import { makeZip } from "./zip";

/**
 * Format CSV (untuk dibuka di Sheets/Excel; BUKAN berkas pemulihan): UTF-8 dengan BOM, pemisah koma, akhir baris CRLF,
 * baris pertama = nama kolom (urutan kolom = baris pertama tabel, alfabet), kutip RFC 4180. null -> kosong; array/objek ->
 * teks JSON; tanggal/waktu = teks ISO apa adanya; rupiah = bilangan bulat tanpa pemisah. Teks yang diawali = + @ (atau - lalu
 * bukan angka) diberi awalan ' agar tidak dibaca sebagai rumus.
 */
export function cell(v: unknown): string {
  if (v === null || v === undefined) return "";
  let s = typeof v === "object" ? JSON.stringify(v) : String(v);
  if (typeof v === "string" && /^(?:[=+@\t\r]|-(?![0-9.]))/.test(s)) s = "'" + s;
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

export function tableToCsv(rows: Row[]): string {
  if (rows.length === 0) return "﻿";
  const cols = Object.keys(rows[0]).sort();
  const lines = [cols.join(",")];
  for (const r of rows) lines.push(cols.map((c) => cell(r[c])).join(","));
  return "﻿" + lines.join("\r\n") + "\r\n";
}

export function makeCsvZip(data: Record<TableName, Row[]>, when: Date): Buffer {
  return makeZip(TABLES.map((t) => ({ name: `${t}.csv`, data: Buffer.from(tableToCsv(data[t] ?? []), "utf8") })), when);
}
