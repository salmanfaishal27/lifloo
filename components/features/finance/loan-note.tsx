import { rp, type LoanTotals } from "@/lib/domain";

/** Satu baris di bawah total yang tidak menghitung pinjaman / sudah dikurangi patungan; kosong bila periodenya tidak punya keduanya. */
export function LoanNote({ x }: { x: LoanTotals }) {
  const loans = [...(x.given ? [`${rp(x.given)} given`] : []), ...(x.repaid ? [`${rp(x.repaid)} repaid`] : [])].join(" and ");
  if (!loans && !x.shared) return null;
  return (
    <p className="sub" style={{ margin: "8px 0" }}>
      {loans && `Loans of ${loans} are not counted.`}{loans && x.shared ? " " : ""}{x.shared ? `Expenses are after ${rp(x.shared)} of shared costs repaid.` : ""}
    </p>
  );
}

/** Baris negatif di rincian kategori supaya bagian-bagiannya cocok dengan total. */
export function SharedRow({ shared }: { shared: number }) {
  return shared ? <div className="met" style={{ marginTop: 10 }}><span>Shared costs repaid</span><b style={{ whiteSpace: "nowrap" }}>{rp(-shared)}</b></div> : null;
}
