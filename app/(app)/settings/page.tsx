import type { Metadata } from "next";
import { SettingsView } from "@/components/features/settings/settings-view";

export const metadata: Metadata = { title: "Settings" };

const TABS = ["pref", "sec", "priv", "data", "health"] as const;

export default async function Page({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab } = await searchParams;
  const initial = TABS.find((t) => t === tab) ?? "pref";
  return <SettingsView key={initial} initialTab={initial} />;
}
