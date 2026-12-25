/** Angka akhir id terbesar, minimal `floor`: id baru tidak pernah bertabrakan dengan data awal (mis. yang dipulihkan dari browser). */
export const lastId = (rows: { id: string }[], floor = 1000): number =>
  rows.reduce((m, r) => Math.max(m, Number(/^[a-z]+(\d+)$/.exec(r.id)?.[1] ?? 0)), floor);
