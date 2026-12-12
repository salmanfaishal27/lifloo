/** Sign-out dari komponen klien: POST /auth/signout lalu navigasi penuh ke /login. */
export async function signOutAndRedirect(): Promise<void> {
  try {
    await fetch("/auth/signout", { method: "POST", credentials: "same-origin" });
  } catch { /* jaringan gagal: tetap arahkan; middleware akan menolak sesi yang sudah tak valid */ }
  window.location.assign("/login?loggedout=1");
}
