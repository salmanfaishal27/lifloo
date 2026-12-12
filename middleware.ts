import { NextResponse, type NextRequest } from "next/server";
import { DEMO_SESSION_COOKIE } from "@/lib/auth/demo-session";

/**
 * Guard route SIMULASI: hanya memeriksa cookie penanda demo (lib/auth/demo-session.ts).
 * Autentikasi nyata (Google Sign-In satu email) belum dibuat — lihat docs/DATA-ARCHITECTURE.md §7.
 */
export function middleware(req: NextRequest) {
  const authed = req.cookies.get(DEMO_SESSION_COOKIE)?.value === "1";
  const { pathname } = req.nextUrl;
  if (pathname === "/login") {
    if (authed) return NextResponse.redirect(new URL("/overview", req.url));
    return NextResponse.next();
  }
  if (!authed) {
    const url = new URL("/login", req.url);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/|favicon.ico|.*\\.(?:png|jpg|jpeg|svg|ico|webp|json|txt|webmanifest)$).*)"],
};
