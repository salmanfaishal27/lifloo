import type { Metadata } from "next";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Masuk" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ keluar?: string }> }) {
  const sp = await searchParams;
  return <LoginForm loggedOut={sp.keluar === "1"} />;
}
