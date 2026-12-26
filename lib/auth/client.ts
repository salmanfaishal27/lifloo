import { clearAnalysis } from "@/lib/ai/analysis-cache";
import { clearDrafts } from "@/lib/review/draft";

/** Ditulis saat keluar; tab lain yang masih menampilkan data nyata mendengarnya (event `storage`) dan memuat ulang. */
export const SIGNED_OUT_KEY = "lifloo_signed_out";

/** Mengakhiri sesi di server dan menghapus laporan AI (berisi angka keuangan) dan draf refleksi dari browser ini. */
async function endSession(): Promise<void> {
  try {
    await fetch("/auth/signout", { method: "POST", credentials: "same-origin" });
  } catch { /* jaringan gagal: tetap arahkan; server yang menentukan apakah sesi masih sah */ }
  try {
    clearAnalysis(window.localStorage);
    clearDrafts(window.localStorage);
    window.localStorage.setItem(SIGNED_OUT_KEY, String(Date.now()));
  } catch { /* penyimpanan diblokir */ }
}

/** Sign-out lalu navigasi penuh ke demo. Bila sesi ternyata belum berakhir, server tetap menampilkan data nyata. */
export async function signOutAndRedirect(): Promise<void> {
  await endSession();
  window.location.assign("/overview");
}
