"use client";

import { useEffect, useState } from "react";
import { Widget } from "@/components/ui/blocks";
import { useApp } from "@/components/providers/app-provider";
import { rp, type PersonLoan } from "@/lib/domain";
import { loadLoans } from "@/lib/loans";
import { userMessage } from "@/lib/repositories/errors";

const nameOf = (p: PersonLoan) => p.person || "No name";

/** Siapa yang masih berutang ke pemilik, dari seluruh riwayat. Tidak tampil bila belum pernah ada pinjaman. */
export function LoansCard() {
  const { data, repos } = useApp();
  const [loans, setLoans] = useState<PersonLoan[]>([]);
  const [err, setErr] = useState("");
  useEffect(() => {
    let live = true;
    loadLoans(repos.transactions, data, data.categories).then(
      (x) => { if (live) { setLoans(x); setErr(""); } }, (e) => { if (live) setErr(userMessage(e)); });
    return () => { live = false; };
  }, [repos, data]);

  if (!loans.length && !err) return null;
  const open = loans.filter((p) => p.remaining > 0), done = loans.filter((p) => p.remaining === 0);
  return (
    <Widget title="Owed to you" sub="Loans you gave, all time">
      {err ? <p className="sub" role="alert">Could not load your loans: {err} Reload the page to try again.</p> : (
        <>
          {open.length > 0 ? (
            <div className="list">
              {open.map((p) => (
                <div className="li" key={p.person}>
                  <div className="grow"><div className="t">{nameOf(p)}</div><div className="s">Lent {rp(p.given)} · Repaid {rp(p.repaid)}</div></div>
                  <b style={{ fontSize: 14, whiteSpace: "nowrap" }}>{rp(p.remaining)} left</b>
                </div>
              ))}
            </div>
          ) : <p className="sub">Nobody owes you money right now.</p>}
          {done.length > 0 && <p className="sub" style={{ marginTop: 8, overflowWrap: "anywhere" }}>Paid back: {done.map((p) => nameOf(p) + (p.overpaid ? ` (${rp(p.overpaid)} more than you lent)` : "")).join(", ")}</p>}
          {loans.some((p) => !p.person) && <p className="sub" style={{ marginTop: 8 }}>To name a person, add them as a subcategory of both loan categories, then choose it on their transactions.</p>}
        </>
      )}
    </Widget>
  );
}
