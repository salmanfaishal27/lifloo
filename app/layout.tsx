import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { UiProviders } from "@/components/providers/ui-providers";

const inter = Inter({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-inter", display: "swap" });

export const metadata: Metadata = {
  title: { default: "LIFLOO — Personal Life OS", template: "%s · LIFLOO" },
  description: "Live better. Track everything.",
};
export const viewport: Viewport = { themeColor: "#100d18", colorScheme: "dark" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={inter.variable}>
      <body><UiProviders>{children}</UiProviders></body>
    </html>
  );
}
