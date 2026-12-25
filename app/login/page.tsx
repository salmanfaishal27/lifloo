import type { Metadata } from "next";
import { readAuthEnv, resolveAuthMode } from "@/lib/auth/mode";
import { safeNextPath } from "@/lib/auth/safe-redirect";
import { LoginForm } from "./login-form";
import { GoogleLogin } from "./google-login";

export const metadata: Metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ loggedout?: string; error?: string; reason?: string; next?: string }> }) {
  const sp = await searchParams;
  const m = resolveAuthMode(readAuthEnv());
  if (m.ok && m.mode === "demo") return <LoginForm loggedOut={sp.loggedout === "1"} />;
  return (
    <GoogleLogin
      loggedOut={sp.loggedout === "1"}
      expired={sp.reason === "expired"}
      failed={sp.error === "signin"}
      next={safeNextPath(sp.next)}
    />
  );
}
