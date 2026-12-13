/** ZIP minimal tanpa dependensi dan tanpa API Node (jalan di browser): metode "stored" (tanpa kompresi), nama UTF-8. */
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
export function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export interface ZipFile { name: string; data: Uint8Array }

export function makeZip(files: readonly ZipFile[], when: Date = new Date()): Uint8Array {
  const enc = new TextEncoder();
  const dosTime = ((when.getUTCHours() << 11) | (when.getUTCMinutes() << 5) | (when.getUTCSeconds() >> 1)) & 0xffff;
  const dosDate = ((Math.max(0, when.getUTCFullYear() - 1980) << 9) | ((when.getUTCMonth() + 1) << 5) | when.getUTCDate()) & 0xffff;
  const names = files.map((f) => enc.encode(f.name));
  let size = 22;
  files.forEach((f, i) => { size += 30 + names[i].length + f.data.length + 46 + names[i].length; });
  const out = new Uint8Array(size);
  const dv = new DataView(out.buffer);
  let p = 0;
  const central: { crc: number; off: number }[] = [];
  files.forEach((f, i) => {
    const crc = crc32(f.data);
    central.push({ crc, off: p });
    dv.setUint32(p, 0x04034b50, true); dv.setUint16(p + 4, 20, true); dv.setUint16(p + 6, 0x0800, true); dv.setUint16(p + 8, 0, true);
    dv.setUint16(p + 10, dosTime, true); dv.setUint16(p + 12, dosDate, true); dv.setUint32(p + 14, crc, true);
    dv.setUint32(p + 18, f.data.length, true); dv.setUint32(p + 22, f.data.length, true); dv.setUint16(p + 26, names[i].length, true);
    p += 30; out.set(names[i], p); p += names[i].length; out.set(f.data, p); p += f.data.length;
  });
  const cdStart = p;
  files.forEach((f, i) => {
    dv.setUint32(p, 0x02014b50, true); dv.setUint16(p + 4, 20, true); dv.setUint16(p + 6, 20, true); dv.setUint16(p + 8, 0x0800, true); dv.setUint16(p + 10, 0, true);
    dv.setUint16(p + 12, dosTime, true); dv.setUint16(p + 14, dosDate, true); dv.setUint32(p + 16, central[i].crc, true);
    dv.setUint32(p + 20, f.data.length, true); dv.setUint32(p + 24, f.data.length, true); dv.setUint16(p + 28, names[i].length, true);
    dv.setUint32(p + 42, central[i].off, true);
    p += 46; out.set(names[i], p); p += names[i].length;
  });
  dv.setUint32(p, 0x06054b50, true); dv.setUint16(p + 8, files.length, true); dv.setUint16(p + 10, files.length, true);
  dv.setUint32(p + 12, p - cdStart, true); dv.setUint32(p + 16, cdStart, true);
  return out;
}
