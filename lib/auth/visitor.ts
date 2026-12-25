/**
 * Pengunjung (demo) vs pemilik di alamat yang sama. Fungsi murni, dipakai middleware dan layout server.
 *
 * Demo HANYA untuk browser tanpa jejak sesi sama sekali. Cookie di sini tidak pernah MEMBERI akses: ada cookie berarti
 * jalur data nyata, yang tetap memverifikasi sesi (getClaims + RLS) dan gagal seperti biasa bila tidak sah.
 */

/**
 * Penanda "pernah masuk di perangkat ini" (httpOnly, tanpa rahasia). Supabase menghapus cookie sesi yang kedaluwarsa;
 * tanpa penanda ini pemilik akan diam-diam melihat demo dan mengira itu datanya. Dihapus hanya oleh Sign out.
 */
export const OWNER_DEVICE_COOKIE = "lifloo_device";

/** Cookie sesi Supabase. `*-code-verifier` hanya sisa alur login Google yang belum selesai, bukan sesi. */
export const isSessionCookie = (name: string): boolean => name.startsWith("sb-") && !name.includes("-code-verifier");

/** Nama cookie yang berisi. Cookie yang dikosongkan saat Sign out dihitung tidak ada, walau browser masih mengirimnya. */
export const cookieNames = (cookies: readonly { name: string; value: string }[]): string[] => cookies.filter((c) => c.value).map((c) => c.name);

export const isVisitor = (cookieNames: readonly string[]): boolean =>
  !cookieNames.some((n) => n === OWNER_DEVICE_COOKIE || isSessionCookie(n));

const DEMO_PAGES = new Set(["overview", "finance", "activities", "habits", "goals", "journal", "health", "growth", "knowledge", "commitments", "assets", "insights", "settings"]);
/** Hanya halaman aplikasi; API, OAuth, dan rute lain tetap menuntut sesi. */
export const isDemoPage = (pathname: string): boolean => pathname === "/" || DEMO_PAGES.has(pathname.split("/")[1]);
