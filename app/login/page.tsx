import type { Metadata } from "next";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ loggedout?: string }> }) {
  const sp = await searchParams;
  return <LoginForm loggedOut={sp.loggedout === "1"} />;
}
