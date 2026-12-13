import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { UiProviders } from "@/components/providers/ui-providers";

const inter = localFont({ src: "./fonts/Inter-Variable.woff2", weight: "100 900", variable: "--font-inter", display: "swap" });

export const metadata: Metadata = {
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
export const viewport: Viewport = { themeColor: "#100d18", colorScheme: "dark" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={inter.variable}>
      <body><UiProviders>{children}</UiProviders></body>
    </html>
  );
}
