import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";

/** @type {import('next').NextConfig} */
const nextConfig = {};

export default nextConfig;

// Hanya aktif saat `next dev`: menyediakan binding Cloudflare (getCloudflareContext) secara lokal.
initOpenNextCloudflareForDev();
