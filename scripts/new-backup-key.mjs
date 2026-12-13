#!/usr/bin/env node
// Membuat pasangan kunci age DI KOMPUTER ANDA. Hanya kunci PUBLIK yang dicetak. Kunci privat ditulis ke berkas.
// Pakai: node scripts/new-backup-key.mjs [jalur-berkas]   (bawaan: ./lifloo-backup.agekey)
import { existsSync, mkdirSync, writeFileSync, chmodSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { generateIdentity, identityToRecipient } from "age-encryption";

const target = resolve(process.argv[2] ?? "lifloo-backup.agekey");
if (existsSync(target)) {
  console.error(`Berkas sudah ada: ${target}\nTidak menimpa. Pilih nama lain: node scripts/new-backup-key.mjs <jalur-baru>`);
  process.exit(1);
}
const identity = await generateIdentity();          // AGE-SECRET-KEY-1… (tidak pernah dicetak)
const recipient = await identityToRecipient(identity);
mkdirSync(dirname(target), { recursive: true });
// Format sama dengan `age-keygen`, jadi `age -d -i <berkas>` bekerja.
writeFileSync(target, `# created: ${new Date().toISOString()}\n# public key: ${recipient}\n${identity}\n`, { flag: "wx", mode: 0o600 });
try { chmodSync(target, 0o600); } catch { /* Windows: mode POSIX tidak berlaku; simpan di folder pribadi */ }

console.log(`
Kunci PUBLIK (aman dibagikan; ini nilai variabel AGE_RECIPIENT di repo lifloo-backup):

  ${recipient}

Kunci PRIVAT ditulis ke:
  ${target}

!!! PERINGATAN !!!
  - Berkas itu satu-satunya cara membuka backup Anda. HILANG = SEMUA BACKUP TIDAK BISA DIBACA, selamanya.
  - JANGAN commit, unggah, kirim lewat chat/email, atau tempel ke GitHub (secrets/variables juga bukan tempatnya).
  - Segera simpan salinannya di PASSWORD MANAGER (dan satu salinan offline), lalu pindahkan dari folder proyek.
  - Berkas ini tidak pernah ditampilkan isinya oleh skrip ini.
`);
