// Gagal bila nama/awalan kunci rahasia muncul di berkas yang dilayani ke browser.
// Memindai .next/static dan .open-next/assets (hasil build). Pemakaian: node scripts/check-client-bundle.mjs [--showcase]
// --showcase (demo publik): memindai SELURUH .open-next (juga kode server) dan menolak alamat Gmail, proyek Supabase, serta kunci apa pun.
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";

const showcase = process.argv.includes("--showcase");
const roots = [".next/static", showcase ? ".open-next" : ".open-next/assets"].filter(existsSync);
if (!roots.length) { console.error("Tidak ada hasil build untuk dipindai (jalankan build dulu)."); process.exit(2); }
const patterns = [
  [/SUPABASE_SERVICE_ROLE/i, "nama variabel SUPABASE_SERVICE_ROLE*"],
  [/SUPABASE_SECRET/i, "nama variabel SUPABASE_SECRET*"],
  [/sb_secret_[A-Za-z0-9_-]{8,}/, "nilai kunci sb_secret_*"],
  [/GOCSPX-[A-Za-z0-9_-]{8,}/, "client secret Google"],
  [/GOOGLE_CLIENT_SECRET/i, "nama variabel GOOGLE_CLIENT_SECRET"],
  [/CLOUDFLARE_API_TOKEN/, "nama variabel CLOUDFLARE_API_TOKEN"],
];
// Nama variabel boleh ada di kode server; di showcase yang dicari adalah NILAI nyata.
if (showcase) patterns.splice(0, patterns.length,
  [/[\w.+-]+@gmail\.com/i, "alamat Gmail"],
  [/\b[a-z]{20}\.supabase\.(co|in)\b/, "proyek Supabase nyata"],
  [/sb_(secret|publishable)_[A-Za-z0-9_-]{8,}/, "kunci Supabase"],
  [/eyJ[A-Za-z0-9_-]{20,}\.eyJ[A-Za-z0-9_-]{20,}/, "token JWT"],
  [/sk-ant-[A-Za-z0-9_-]{8,}/, "kunci Anthropic"],
  [/GOCSPX-[A-Za-z0-9_-]{8,}/, "client secret Google"],
  [/calendar\.google\.com\/calendar\/ical\/\S+private-/, "alamat rahasia Google Calendar"]);
const hits = [];
function walk(d) {
  for (const n of readdirSync(d)) {
    const p = join(d, n); const st = statSync(p);
    if (st.isDirectory()) { walk(p); continue; }
    if (!/\.(js|mjs|css|html|json|txt|map)$/.test(n) || st.size > 20_000_000) continue;
    const t = readFileSync(p, "utf8");
    // Alamat Gmail di node_modules = kredit pembuat pustaka, bukan data aplikasi.
    for (const [re, label] of patterns) if (re.test(t) && !(label === "alamat Gmail" && p.includes("node_modules"))) hits.push(`${p}: ${label}`);
  }
}
roots.forEach(walk);
if (hits.length) { console.error("::error::Rahasia terdeteksi di bundel klien:\n" + hits.join("\n")); process.exit(1); }
console.log(`Bundel klien bersih (${roots.join(", ")}).`);
