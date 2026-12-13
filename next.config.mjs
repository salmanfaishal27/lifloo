import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";
import { securityHeaders } from "./lib/security/headers.ts";

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Header statis untuk semua rute (halaman, /api, aset); tanpa kerja per-request di Worker.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders({
          supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
          dev: process.env.NODE_ENV !== "production",
        }),
      },
    ];
  },
};

export default nextConfig;

// Hanya aktif saat `next dev`: menyediakan binding Cloudflare (getCloudflareContext) secara lokal.
initOpenNextCloudflareForDev();
