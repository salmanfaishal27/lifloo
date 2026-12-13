#!/usr/bin/env node
// Verifikasi backup: dekripsi LOKAL lalu cetak hanya jumlah baris per tabel + rentang tanggal. Tidak pernah mencetak isi baris.
// Pakai: node scripts/verify-backup.mjs <berkas.age> --identity <berkas-kunci>
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { Decrypter } from "age-encryption";

const args = process.argv.slice(2);
const file = args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--identity");
const idIdx = args.indexOf("--identity");
const idFile = idIdx >= 0 ? args[idIdx + 1] : undefined;
if (!file || !idFile) { console.error("Pakai: node scripts/verify-backup.mjs <berkas.age> --identity <berkas-kunci>"); process.exit(2); }

try {
  const identity = readFileSync(idFile, "utf8").split(/\r?\n/).map((l) => l.trim()).find((l) => l.startsWith("AGE-SECRET-KEY-"));
  if (!identity) throw new Error("Berkas kunci tidak memuat baris AGE-SECRET-KEY-…");
  const d = new Decrypter(); d.addIdentity(identity);
  const json = JSON.parse(gunzipSync(await d.decrypt(readFileSync(file))).toString("utf8"));
  const { manifest, tables } = json;
  if (!manifest || !tables) throw new Error("Isi bukan bundel LIFLOO.");
  let problems = 0, total = 0;
  console.log(`Backup dibuat : ${manifest.created_at}  (format ${manifest.format}, skema ${manifest.schema_version})`);
  console.log("Tabel".padEnd(20) + "Baris".padStart(8) + "  Cocok manifest");
  for (const [t, rows] of Object.entries(tables)) {
    const exp = manifest.tables?.[t]?.rows; const ok = exp === rows.length; if (!ok) problems++;
    total += rows.length; console.log(t.padEnd(20) + String(rows.length).padStart(8) + "  " + (ok ? "ya" : `TIDAK (manifest ${exp})`));
  }
  const dates = (tables.transactions ?? []).map((r) => r.tx_date).filter((x) => typeof x === "string").sort();
  console.log(`Total baris   : ${total}`);
  console.log(`Rentang tanggal transaksi: ${dates.length ? `${dates[0]} s/d ${dates[dates.length - 1]}` : "(tidak ada transaksi)"}`);
  if (problems) { console.error(`${problems} tabel tidak cocok dengan manifest.`); process.exit(1); }
  console.log("OK: backup dapat dibuka dan jumlah barisnya cocok dengan manifest.");
} catch (e) {
  console.error("GAGAL: " + (e instanceof Error ? e.message : "kesalahan tak dikenal"));
  process.exit(1);
}
