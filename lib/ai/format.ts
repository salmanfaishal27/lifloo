/** Satu-satunya pemformat angka untuk blok DATA AI: gaya Indonesia (titik ribuan, koma desimal). Murni. */
const group = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ".");

/** Rupiah penuh: "Rp 55.667.520"; negatif "-Rp 2.211.142". */
export function rupiah(n: number): string {
  const r = Math.round(n);
  return `${r < 0 ? "-" : ""}Rp ${group(Math.abs(r))}`;
}
/** Rupiah dibulatkan untuk teks naratif: "Rp 55,7 juta", "Rp 1,4 miliar"; di bawah 1 juta memakai angka penuh. */
export function rupiahShort(n: number): string {
  const r = Math.round(n), a = Math.abs(r), sign = r < 0 ? "-" : "";
  const dec = (v: number) => (Math.round(v * 10) / 10).toFixed(1).replace(".", ",");
  if (a >= 1_000_000_000) return `${sign}Rp ${dec(a / 1_000_000_000)} miliar`;
  if (a >= 1_000_000) return `${sign}Rp ${dec(a / 1_000_000)} juta`;
  return rupiah(r);
}
/** Persen satu desimal dengan koma: "37,3%". */
export function percent1(n: number): string {
  return `${(Math.round(n * 10) / 10).toFixed(1).replace(".", ",")}%`;
}
