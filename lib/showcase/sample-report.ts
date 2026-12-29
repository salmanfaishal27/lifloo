/**
 * Contoh laporan keuangan untuk demo publik: teks tetap, angka dihitung dari data demo yang sedang tampil (termasuk
 * perubahan pengunjung) sehingga selalu cocok dengan layar. Tanpa API dan tanpa penyimpanan. Bahasa Indonesia, seperti
 * laporan asli (AI_REPORT_LANGUAGE); judul bagian adalah token yang dipecah `splitReport`.
 */
import {
  budgetPercent, budgetStatus, billStatus, expenseByCategory, loanTotals, monthOf, monthRange, reviewPeriod, rp, spentInCategory, sumByKind, totalBalance, totalOutstandingDebt,
  UNCATEGORIZED, type Snapshot,
} from "../domain";

export function sampleReport(d: Snapshot, today: string): string {
  const month = monthOf(today), range = monthRange(month), prev = reviewPeriod("monthly", today, today).prev;
  const income = sumByKind(d.transactions, "income", range), expense = sumByKind(d.transactions, "expense", range), net = income - expense;
  const prevExpense = sumByKind(d.transactions, "expense", [prev.start, prev.end]);
  const top = expenseByCategory(d.transactions, range)[0];
  /** Hanya anggaran yang paling ketat, supaya laporan tetap pendek. */
  const [tight] = d.budgets.filter((b) => b.month === month)
    .map((b) => ({ ...b, spent: spentInCategory(d.transactions, b.category, month) }))
    .filter((b) => budgetStatus(budgetPercent(b.spent, b.amount)).level !== "aman")
    .sort((a, b) => budgetPercent(b.spent, b.amount) - budgetPercent(a.spent, a.amount));
  const overdue = d.bills.filter((b) => billStatus(b, today) === "Overdue");
  const debt = totalOutstandingDebt(d.debts);
  const unsorted = d.transactions.filter((t) => t.category === UNCATEGORIZED && monthOf(t.date) === month).length;

  const loans = loanTotals(d.transactions, range);
  const notCounted = [...(loans.given ? [`${rp(loans.given)} diberikan`] : []), ...(loans.repaid ? [`${rp(loans.repaid)} dikembalikan`] : [])].join(" dan ");

  const compare = expense === prevExpense ? "sama dengan" : `${rp(Math.abs(expense - prevExpense))} lebih ${expense > prevExpense ? "tinggi" : "rendah"} dari`;
  const watch = [
    ...(tight ? [`- Anggaran ${tight.category} ${tight.spent > tight.amount ? "sudah terlampaui" : "hampir habis"}: terpakai ${rp(tight.spent)} dari ${rp(tight.amount)}.`] : []),
    ...(overdue.length ? [`- ${overdue.length} tagihan lewat jatuh tempo, total ${rp(overdue.reduce((s, b) => s + b.amount, 0))}.`] : []),
    ...(debt > 0 ? [`- Sisa utang ${rp(debt)}.`] : []),
  ];
  return [
    `Overall condition: Total saldo akun aktif ${rp(totalBalance(d.accounts, d.transactions))}. Bulan ini pemasukan ${rp(income)} dan pengeluaran ${rp(expense)}, jadi arus kas bersih ${net < 0 ? "defisit" : "surplus"} ${rp(Math.abs(net))}.`,
    `What changed: Pengeluaran bulan ini ${compare} periode yang sama bulan lalu (${rp(prevExpense)}).${top ? ` Kategori terbesar adalah ${top.category}, sebesar ${rp(top.amount)}.` : ""}${loans.shared ? ` Patungan yang diganti teman, ${rp(loans.shared)}, sudah mengurangi pengeluaran.` : ""}${notCounted ? ` Pinjaman ${notCounted} tidak dihitung.` : ""}`,
    "Watch out for:", ...(watch.length ? watch : ["Tidak ada anggaran yang hampir habis, tagihan yang terlambat, atau utang."]),
    "Suggestions:",
    ...(overdue.length ? ["- Dahulukan tagihan yang sudah lewat jatuh tempo."] : []),
    ...(tight ? [`- Tinjau lagi pengeluaran atau batas anggaran ${tight.category}.`] : []),
    ...(unsorted ? [`- Beri kategori pada ${unsorted} transaksi bulan ini yang masih ${UNCATEGORIZED}.`] : []),
    "- Catat transaksi secara rutin supaya perbandingan bulan depan lebih akurat.",
    "Data limits: Hanya mencakup akun, transaksi, anggaran, tagihan, dan utang di demo ini. Semua datanya karangan.",
  ].join("\n");
}
