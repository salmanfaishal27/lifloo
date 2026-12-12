// Validasi variabel build sebelum deploy staging/production (APP-004).
// Pemakaian: node scripts/check-build-env.mjs <staging|production>
// NEXT_PUBLIC_* dibakukan saat build, jadi harus ada SEBELUM `opennextjs-cloudflare build`.
const target = process.argv[2];
const errors = [];
if (!["staging", "production"].includes(target ?? "")) {
  console.error("Pemakaian: node scripts/check-build-env.mjs <staging|production>");
  process.exit(2);
}
const need = (name) => { if (!(process.env[name] ?? "").trim()) errors.push(`${name} kosong`); };
need("NEXT_PUBLIC_SUPABASE_URL");
need("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
need("APP_ENV");
const url = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim();
if (url && !/^https:\/\/[^/\s]+/.test(url)) errors.push("NEXT_PUBLIC_SUPABASE_URL harus diawali https://");
const key = (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "").trim();
if (/^sb_secret_|service_role/i.test(key)) errors.push("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY tampak kunci SECRET. Pakai kunci publishable.");
if (key && !/^(sb_publishable_|eyJ)/.test(key)) errors.push("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY bukan format kunci publishable (sb_publishable_...) / anon.");
const mode = (process.env.AUTH_MODE ?? "supabase").trim().toLowerCase() || "supabase";
if (mode !== "supabase") errors.push(`AUTH_MODE=${mode} tidak boleh untuk ${target} (hanya "supabase"; "demo" khusus development)`);
// DATA_MODE (runtime Worker; diteruskan lewat wrangler --var). MASA TRANSISI: kosong = PERINGATAN saja, supaya deploy
// produksi yang berjalan tidak gagal sebelum pemilik mengisi variabel. Nilai yang salah = GAGAL (variabel ini baru,
// jadi tidak bisa merusak deploy yang sudah ada). Ubah peringatan jadi error setelah REQUIRE_EXPLICIT_DATA_MODE=true.
const dataMode = (process.env.DATA_MODE ?? "").trim().toLowerCase();
if (dataMode === "") {
  console.warn(`::warning::DATA_MODE belum diisi untuk ${target}: aplikasi akan tampil sebagai DATA CONTOH (tidak menyimpan apa pun) dengan banner peringatan. Isi variabel DATA_MODE=supabase di Settings > Environments > ${target} setelah migrasi database siap (docs/DEPLOYMENT.md).`);
} else if (dataMode !== "supabase" && dataMode !== "memory") {
  errors.push(`DATA_MODE=${dataMode} tidak valid (hanya "supabase")`);
} else if (dataMode === "memory") {
  errors.push(`DATA_MODE=memory tidak boleh untuk ${target}: login nyata dengan data palsu yang tampak tersimpan. Pakai "supabase" atau kosongkan.`);
}
const appEnv = (process.env.APP_ENV ?? "").trim();
if (appEnv && appEnv !== target) errors.push(`APP_ENV=${appEnv} tidak sama dengan target deploy "${target}"`);
if (errors.length) {
  console.error(`::error::Build ${target} DIBATALKAN (tidak men-deploy apa pun):`);
  for (const e of errors) console.error(` - ${e}`);
  console.error("Isi di Settings > Environments > " + target + " > Environment variables (lihat docs/AUTH-SETUP.md).");
  process.exit(1);
}
console.log(`Variabel build ${target} OK (nilai tidak dicetak).`);
