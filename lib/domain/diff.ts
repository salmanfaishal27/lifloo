/**
 * Mencari entri BARU saat UI memberi daftar lengkap yang sudah ditambah (push / unshift / geser jendela).
 * Dipakai adapter database agar penulisan hanya menambah baris riwayat (tidak pernah menghapus).
 * Entri yang hilang dari daftar baru TIDAK dianggap dihapus (jendela baca terbatas, riwayat tetap).
 */
const key = (x: unknown): string => JSON.stringify(x);

export function addedEntries<T>(old: readonly T[], next: readonly T[]): T[] {
  const o = old.map(key);
  const n = next.map(key);
  const eq = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
  // push: [...old, baru]
  if (n.length >= o.length && eq(o, n.slice(0, o.length))) return next.slice(o.length);
  // unshift: [baru, ...old]
  if (n.length >= o.length && eq(o, n.slice(n.length - o.length))) return next.slice(0, n.length - o.length);
  // jendela bergeser (geser awal + tambah akhir): ekor lama = kepala baru
  for (let m = 1; m < o.length; m++) {
    const tail = o.slice(m);
    if (n.length >= tail.length && eq(tail, n.slice(0, tail.length))) return next.slice(tail.length);
  }
  // cadangan: selisih multiset
  const left = new Map<string, number>();
  for (const k of o) left.set(k, (left.get(k) ?? 0) + 1);
  const out: T[] = [];
  next.forEach((x, i) => {
    const c = left.get(n[i]) ?? 0;
    if (c > 0) left.set(n[i], c - 1);
    else out.push(x);
  });
  return out;
}
