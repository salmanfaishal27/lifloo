/** Piutang per orang dari seluruh riwayat, untuk kartu Finance dan `get_finance_summary`. */
import { loansByPerson, moneyRole, type Category, type PersonLoan, type Snapshot, type Transaction } from "./domain";
import { TX_PAGE_MAX, type TransactionRepository } from "./repositories";
import { InvalidInputError } from "./repositories/errors";

const MAX_PAGES = 6;

/** Riwayat lama hanya diambil bila jendela snapshot terpotong, dan hanya kategori pinjaman. Melewati batas = ditolak, tidak pernah dijumlahkan sebagian. */
export async function loadLoans(repo: Pick<TransactionRepository, "page">, snap: Pick<Snapshot, "transactions" | "history">, categories: readonly Category[]): Promise<PersonLoan[]> {
  if (!snap.history?.truncated) return loansByPerson(snap.transactions);
  const loanCategories = categories.filter((c) => ["lent", "repaid"].includes(moneyRole({ kind: c.kind, category: c.name })));
  const parts = await Promise.all(loanCategories.map(async (c) => {
    const out: Transaction[] = [];
    let cursor: string | undefined;
    for (let i = 0; i < MAX_PAGES; i++) {
      const page = await repo.page({ category: c.name, kind: c.kind, limit: TX_PAGE_MAX, cursor });
      out.push(...page.items);
      if (!page.nextCursor) return out;
      cursor = page.nextCursor;
    }
    throw new InvalidInputError(`"${c.name}" has more than ${MAX_PAGES * TX_PAGE_MAX} transactions, too many to add up here.`);
  }));
  return loansByPerson(parts.flat());
}
