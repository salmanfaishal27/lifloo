import type { Metadata } from "next";
import { FinanceView, type FTab } from "@/components/features/finance/finance-view";

export const metadata: Metadata = { title: "Finance" };

const TABS: Record<string, FTab> = {
  summary: "ringkasan", accounts: "akun", transactions: "transaksi", budgets: "anggaran", categories: "kategori", health: "health",
};

export default async function Page({ searchParams }: { searchParams: Promise<{ tab?: string; category?: string }> }) {
  const { tab, category } = await searchParams;
  const initial = (tab && TABS[tab]) || "ringkasan";
  return <FinanceView key={`${initial}:${category ?? ""}`} initialTab={initial} initialCategory={category ?? ""} />;
}
