// Membuat TOKEN catat-cepat untuk HP + SQL yang menyimpan HASH-nya saja.
// Jalankan SENDIRI di komputer Anda:   node scripts/new-capture-token.mjs [label]
// Token hanya dicetak ke layar ini (jangan ditempel ke chat/repo). Yang masuk database hanyalah hash SHA-256.
import { createHash, randomBytes } from "node:crypto";

const label = (process.argv[2] ?? "iphone").replace(/[^a-z0-9 _-]/gi, "").slice(0, 40) || "iphone";
const token = randomBytes(30).toString("base64url"); // 40 karakter, 240 bit
const hash = createHash("sha256").update(token, "utf8").digest("hex");

console.log("\n=== TOKEN (simpan HANYA di Shortcut HP Anda; jangan dibagikan) ===\n");
console.log(token);
console.log("\n=== Jalankan SQL ini di Supabase > SQL Editor (hanya hash yang disimpan) ===\n");
console.log(`insert into public.capture_tokens (owner_id, label, token_hash)
select id, '${label}', '${hash}' from auth.users order by created_at limit 1;`);
console.log("\nCabut token kapan saja (mis. HP hilang):");
console.log(`update public.capture_tokens set revoked_at = now() where label = '${label}' and revoked_at is null;\n`);
