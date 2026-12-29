import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { readAuthEnv, resolveAuthMode } from "@/lib/auth/mode";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { decide } from "./actions";

export const metadata: Metadata = { title: "Connect an app" };
export const dynamic = "force-dynamic";

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="login">
      <div className="lcard">
        <h1 style={{ fontSize: 22, letterSpacing: "-.6px", marginBottom: 12 }}>{title}</h1>
        {children}
      </div>
    </main>
  );
}

const failed = (
  <Card title="Request not valid">
    <p className="sub">This connection request is missing or has expired. Start again from the app you were connecting.</p>
  </Card>
);

export default async function ConsentPage({ searchParams }: { searchParams: Promise<{ authorization_id?: string }> }) {
  const { authorization_id: id } = await searchParams;
  const m = resolveAuthMode(readAuthEnv());
  if (!id || !m.ok || m.mode !== "supabase") return failed;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.oauth.getAuthorizationDetails(id);
  if (error || !data) return failed;
  // Sudah pernah disetujui: Supabase langsung memberi URL kembali.
  if (!("authorization_id" in data)) redirect(data.redirect_url);

  return (
    <Card title={`Connect ${data.client.name || "this app"}?`}>
      <p style={{ fontSize: 13, marginBottom: 8 }}>It will be able to read all your LIFLOO data, and to add, change and remove records one at a time: accounts, transactions, bills, tasks, schedule, habits, goals, journal and more. Most removed records cannot be restored in the app. It cannot change your name, privacy permissions or Notion settings.</p>
      <p className="sub" style={{ marginBottom: 8, overflowWrap: "anywhere" }}>You will be sent back to: <b>{data.redirect_uri}</b></p>
      <p className="sub" style={{ marginBottom: 16 }}>Approve only if you started this yourself just now.</p>
      <form action={decide}>
        <input type="hidden" name="authorization_id" value={id} />
        <button className="btn pri" style={{ width: "100%", minHeight: 46 }} type="submit" name="decision" value="approve">Approve</button>
        <button className="btn" style={{ width: "100%", marginTop: 8, minHeight: 46 }} type="submit" name="decision" value="deny">Deny</button>
      </form>
    </Card>
  );
}
