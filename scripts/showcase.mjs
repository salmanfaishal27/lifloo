// Demo portofolio publik (docs/SHOWCASE.md). Pemakaian: node scripts/showcase.mjs <build|preview|deploy>
// Selalu membangun ulang TANPA konfigurasi nyata, memindai hasilnya, lalu (preview/deploy) memakai wrangler.showcase.jsonc.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";

const action = process.argv[2];
if (!["build", "preview", "deploy"].includes(action)) { console.error("Pemakaian: node scripts/showcase.mjs <build|preview|deploy>"); process.exit(2); }

// OpenNext menyalin isi .env* ke Worker dan Wrangler membaca .dev.vars: jangan pernah ikut ke demo publik.
const files = [".env", ".env.local", ".env.production", ".env.production.local", ".dev.vars"].filter(existsSync);
if (files.length) { console.error(`::error::Build showcase DIBATALKAN: ada ${files.join(", ")}. Jalankan dari klon bersih.`); process.exit(1); }

const env = { ...process.env, APP_ENV: "showcase", AUTH_MODE: "showcase", DATA_MODE: "memory" };
for (const k of Object.keys(env)) if (/SUPABASE|ANTHROPIC|NOTION|GOOGLE|^APP_URL$/i.test(k)) delete env[k];

function run(cmd) {
  const r = spawnSync(cmd, { stdio: "inherit", shell: true, env });
  if (r.status !== 0) process.exit(r.status ?? 1);
}
const cfg = "--config wrangler.showcase.jsonc";
run(`npx opennextjs-cloudflare build ${cfg}`);
run("node scripts/check-client-bundle.mjs --showcase");
if (action !== "build") run(`npx opennextjs-cloudflare ${action} ${cfg}`);
