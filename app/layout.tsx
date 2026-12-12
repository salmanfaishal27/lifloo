import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "LIFLOO — Your Personal Life OS",
  description: "Live better. Track everything.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="id">
      <body>{children}</body>
    </html>
  );
}
