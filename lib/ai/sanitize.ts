/**
 * Pembersih catatan transaksi sebelum dikirim ke penyedia AI. Tujuan: membuang pengenal (nomor kartu/rekening,
 * referensi QRIS/NBMB, email, telepon) dan semua yang bisa dipakai memecah pembatas data (baris baru, <<< >>>).
 * Teks tetap diperlakukan sebagai DATA tak tepercaya oleh prompt; ini lapis tambahan, bukan satu-satunya.
 */
export const NOTE_MAX = 80;

export function sanitizeNote(raw: string): string {
  let s = String(raw ?? "");
  s = s.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ");           // baris baru & kontrol -> spasi
  s = s.replace(/DATA_(?:BEGIN|END)\w*/gi, " ");                           // tiruan penanda data
  s = s.replace(/[<>`|]+/g, " ");                                          // pembatas/markup -> spasi ("|" dipakai sebagai pemisah kolom)
  s = s.replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "[email]");              // email
  s = s.replace(/https?:\/\/\S+|www\.\S+/gi, "[url]");                     // tautan
  s = s.replace(/#\S*/g, " ");                                             // blob referensi berawalan #
  s = s.replace(/\b(QRIS|NBMB)\b[\s:/-]*[A-Za-z0-9-]{5,}/gi, "$1");         // kode QRIS/NBMB
  s = s.replace(/\b(?:NBMB|QRIS)[A-Za-z0-9-]{4,}/gi, " ");
  s = s.replace(/(?:\*{2,}|x{2,}|X{2,}|•{2,})[\s-]?\d{2,}/g, "[card]");     // fragmen kartu: **** 1234
  s = s.replace(/\+?\d[\d\s().-]{7,}\d/g, (m) => (/\D/.test(m.replace(/^\+/, "")) && m.replace(/\D/g, "").length >= 8 ? "[phone]" : m)); // telepon/nomor ber-pemisah
  s = s.replace(/\d{6,}/g, "[#]");                                         // deretan 6+ digit
  s = s.replace(/\b(?=[A-Za-z0-9]*\d)(?=[A-Za-z0-9]*[A-Za-z])[A-Za-z0-9]{12,}\b/g, " "); // token acak campuran panjang
  s = s.replace(/\s+/g, " ").trim();
  if (s.length > NOTE_MAX) s = s.slice(0, NOTE_MAX).trimEnd();
  return s;
}

/** Nama akun/kategori: hanya dibersihkan dari pembatas dan dipotong (bukan teks bebas panjang). */
export function sanitizeLabel(raw: string, max = 60): string {
  return String(raw ?? "").replace(/DATA_(?:BEGIN|END)\w*/gi, " ").replace(/[\u0000-\u001f\u007f<>`|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}
