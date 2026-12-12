"use client";

import { useState } from "react";
import { Alert } from "@/components/ui/blocks";
import { useApp } from "@/components/providers/app-provider";
import { useToast } from "@/components/providers/toast";
import { requestFinanceDefaults } from "@/lib/adapters/http";
import { userMessage } from "@/lib/repositories/errors";

/**
 * Pengisian awal eksplisit untuk database kosong (hanya mode supabase). Membuat kategori bawaan dan satu
 * akun "Cash" yang BELUM ada; tidak menimpa apa pun. Bukan seed.sql dan bukan data contoh.
 */
export function SetupPanel() {
  const { mode, data, refresh } = useApp();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (mode !== "supabase" || (data.categories.length > 0 && data.accounts.length > 0)) return null;

  async function run() {
    setBusy(true);
    setError("");
    try {
      const r = await requestFinanceDefaults({ onUnauthenticated: () => window.location.assign("/login?reason=expired") });
      await refresh();
      toast(`Created ${r.categoriesCreated} categories${r.accountCreated ? " and a Cash account" : ""}.`);
    } catch (e) {
      setError(userMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="w" aria-label="Set up Finance" style={{ marginBottom: 14 }}>
      <div className="wh"><div><h2>Set up Finance</h2><p>Your database is empty. Start with default categories and one account.</p></div></div>
      <p className="sub" style={{ marginBottom: 10 }}>
        This creates only what is missing: the default income and expense categories{data.accounts.length === 0 ? " and one account named Cash (opening balance Rp 0)" : ""}.
        Nothing is overwritten and no sample data is added. You can rename or archive them afterwards.
      </p>
      {error && <Alert role="alert" icon="alert" style={{ marginBottom: 10 }}>{error}</Alert>}
      <button type="button" className="btn pri" disabled={busy} onClick={run}>{busy ? "Creating…" : "Create default categories"}</button>
    </section>
  );
}
