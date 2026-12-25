import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { headers } from "next/headers";
import "./globals.css";
import { UiProviders } from "@/components/providers/ui-providers";
import { isShowcase } from "@/lib/auth/mode";

const inter = localFont({ src: "./fonts/Inter-Variable.woff2", weight: "100 900", variable: "--font-inter", display: "swap" });

const base: Metadata = {
  title: { default: "LIFLOO — Personal Life OS", template: "%s · LIFLOO" },
  description: "Live better. Track everything.",
  applicationName: "LIFLOO",
  // Tautan <link rel="manifest"> ditambahkan otomatis oleh app/manifest.ts.
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/icons/icon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
  // iOS: layar penuh dari layar utama. Status bar "black" = latar hitam tanpa menimpa konten (aman tanpa safe-area).
  appleWebApp: { capable: true, title: "LIFLOO", statusBarStyle: "black" },
  formatDetection: { telephone: false },
};

/** Demo portofolio publik: judul, deskripsi, dan gambar pratinjau tautan. Aplikasi pribadi memakai `base` apa adanya. */
export async function generateMetadata(): Promise<Metadata> {
  if (!isShowcase()) return base;
  const host = (await headers()).get("host") ?? "localhost";
  const title = "LIFLOO: Personal Life OS (live demo)";
  const description = "A personal dashboard for money, tasks, habits, goals and journal. Interactive portfolio demo with invented data.";
  const images = [{ url: "/showcase-og.png", width: 1200, height: 630, alt: "LIFLOO overview dashboard with sample data" }];
  return {
    ...base, title: { default: title, template: "%s · LIFLOO demo" }, description,
    metadataBase: new URL(`${host.startsWith("localhost") ? "http" : "https"}://${host}`),
    openGraph: { type: "website", siteName: "LIFLOO", title, description, images },
    twitter: { card: "summary_large_image", title, description, images },
  };
}
export const viewport: Viewport = { themeColor: "#14150f", colorScheme: "dark" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={inter.variable}>
      <body><UiProviders>{children}</UiProviders></body>
    </html>
  );
}
