"use client";

import { Alert } from "@/components/ui/blocks";

/**
 * Batas galat untuk halaman aplikasi. Saat DATA_MODE=supabase dan database tidak terjangkau, layout gagal
 * memuat data: tampilkan pesan jelas (tanpa detail teknis) alih-alih data contoh yang tampak seperti data asli.
 */
export default function AppError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div style={{ padding: 16, maxWidth: 560 }}>
      <Alert kind="er" icon="alert" role="alert">
        <b>Could not load your data.</b> Nothing was changed. Check your connection and try again; if it keeps happening, see the troubleshooting section in docs/DEPLOYMENT.md.
      </Alert>
      <button type="button" className="btn pri" style={{ marginTop: 12 }} onClick={reset}>Try again</button>
    </div>
  );
}
