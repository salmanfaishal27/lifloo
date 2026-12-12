import type { SuggestionDismissal } from "../../domain/financial-health/dismissals";
import type { DismissalRepository } from "../../repositories";

/** Penyimpanan dismissal berbasis daftar; dipakai bersama adapter memory dan adapter localStorage. */
export function createDismissalStore(
  load: () => SuggestionDismissal[],
  save: (list: SuggestionDismissal[]) => void,
): DismissalRepository {
  const put = (list: SuggestionDismissal[]) => {
    save(list);
    return structuredClone(list);
  };
  const without = (key: string) => load().filter((d) => d.key !== key);
  return {
    async list() { return structuredClone(load()); },
    async dismiss(key) { return put([...without(key), { key }]); },
    async snooze(key, until) { return put([...without(key), { key, until }]); },
    async restore(key) { return put(without(key)); },
    async restoreAll() { return put([]); },
  };
}

/** Dismissal hanya di memori (uji dan SSR). */
export function createMemoryDismissals(initial: SuggestionDismissal[] = []): DismissalRepository {
  let list = structuredClone(initial);
  return createDismissalStore(() => list, (l) => { list = structuredClone(l); });
}
