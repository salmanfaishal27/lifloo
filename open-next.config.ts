import { defineCloudflareConfig } from "@opennextjs/cloudflare";

// Konfigurasi minimal: tanpa R2/KV/D1 (cache inkremental belum dipakai; data di Supabase).
// Bila nanti butuh ISR/cache, tambahkan override di sini (lihat docs/DEPLOYMENT.md).
export default defineCloudflareConfig();
