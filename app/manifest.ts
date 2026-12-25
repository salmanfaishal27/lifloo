import type { MetadataRoute } from "next";

/**
 * Manifest PWA: LIFLOO dapat dipasang di layar utama HP dan tampil layar penuh.
 * Sengaja TANPA service worker: data keuangan bersifat privat, jadi tidak ada cache offline di perangkat.
 * Berkas ini dilayani di /manifest.webmanifest (dikecualikan dari penjaga login oleh matcher middleware).
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "LIFLOO — Personal Life OS",
    short_name: "LIFLOO",
    description: "Live better. Track everything.",
    start_url: "/overview",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#14150f",
    theme_color: "#14150f",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
