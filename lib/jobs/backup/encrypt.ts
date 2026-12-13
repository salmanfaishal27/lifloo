import { Decrypter, Encrypter } from "age-encryption";

/** Penerima age publik: "age1" + bech32 (huruf kecil). Kunci privat ("AGE-SECRET-KEY-1…") DITOLAK di sini. */
export const RECIPIENT_RE = /^age1[02-9ac-hj-np-z]{50,}$/;

export function assertRecipient(raw: string | undefined): string {
  const r = (raw ?? "").trim();
  if (/^AGE-SECRET-KEY-/i.test(r)) throw new Error("AGE_RECIPIENT berisi KUNCI PRIVAT. Isi dengan kunci PUBLIK (age1…) saja; kunci privat jangan ditaruh di mana pun di GitHub.");
  if (!RECIPIENT_RE.test(r)) throw new Error("AGE_RECIPIENT bukan kunci publik age yang valid (harus diawali age1…).");
  return r;
}

/** Format age standar (X25519 + ChaCha20-Poly1305): dapat dibuka dengan `age -d -i <kunci>` tanpa kode LIFLOO. */
export async function encryptForRecipient(plain: Uint8Array, recipient: string): Promise<Uint8Array> {
  const e = new Encrypter();
  e.addRecipient(assertRecipient(recipient));
  return e.encrypt(plain);
}

/** Dipakai tes dan verifikator. `identity` = isi "AGE-SECRET-KEY-1…". Tidak pernah dicatat. */
export async function decryptWithIdentity(cipher: Uint8Array, identity: string): Promise<Uint8Array> {
  const d = new Decrypter();
  d.addIdentity(identity);
  return d.decrypt(cipher);
}
