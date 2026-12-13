import type { Cell } from "./csv";
import { guardText } from "./csv";
import { makeZip } from "./zip";

/**
 * Penulis .xlsx minimal (SpreadsheetML + ZIP), tanpa dependensi, jalan penuh di browser dan tidak memakai eval.
 * Angka = sel numerik, boolean = sel boolean, teks = inline string (tanggal ISO tetap teks). Baris pertama = header tebal + dibekukan.
 */
export interface Sheet { name: string; columns: readonly string[]; rows: readonly (readonly Cell[])[] }

const enc = new TextEncoder();
const xmlEsc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const BAD_XML = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;
const clean = (s: string) => xmlEsc(s.replace(BAD_XML, ""));

export function colRef(i: number): string {
  let s = ""; let n = i + 1;
  while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); }
  return s;
}

/** Nama sheet Excel: maks 31 karakter, tanpa []:*?/\ , unik (tanpa membedakan huruf besar/kecil). */
export function sheetNames(names: readonly string[]): string[] {
  const used = new Set<string>();
  return names.map((n) => {
    let base = n.replace(/[[\]:*?/\\]/g, " ").trim().slice(0, 31) || "Sheet";
    let cand = base; let k = 2;
    while (used.has(cand.toLowerCase())) { const suf = ` (${k++})`; cand = base.slice(0, 31 - suf.length) + suf; }
    used.add(cand.toLowerCase());
    base = cand;
    return base;
  });
}

function cellXml(ref: string, v: Cell, header: boolean): string {
  if (v === null || v === undefined || v === "") return "";
  if (typeof v === "number") {
    if (!Number.isFinite(v)) return "";
    return `<c r="${ref}"${Number.isInteger(v) ? ' s="2"' : ""}><v>${v}</v></c>`;
  }
  if (typeof v === "boolean") return `<c r="${ref}" t="b"><v>${v ? 1 : 0}</v></c>`;
  const text = header ? v : guardText(v);
  return `<c r="${ref}" t="inlineStr"${header ? ' s="1"' : ""}><is><t xml:space="preserve">${clean(text)}</t></is></c>`;
}

function sheetXml(s: Sheet): string {
  const widths = s.columns.map((c, i) => {
    let w = c.length;
    for (let r = 0; r < Math.min(s.rows.length, 200); r++) { const v = s.rows[r][i]; if (v != null) w = Math.max(w, String(v).length); }
    return Math.min(60, Math.max(8, w + 2));
  });
  const parts: string[] = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
    '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>',
    "<cols>" + widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("") + "</cols>",
    "<sheetData>",
    `<row r="1">${s.columns.map((c, i) => cellXml(colRef(i) + "1", c, true)).join("")}</row>`,
  ];
  s.rows.forEach((row, r) => {
    parts.push(`<row r="${r + 2}">${row.map((v, i) => cellXml(colRef(i) + (r + 2), v, false)).join("")}</row>`);
  });
  parts.push("</sheetData></worksheet>");
  return parts.join("");
}

export function buildXlsx(sheets: readonly Sheet[], when: Date = new Date()): Uint8Array {
  if (!sheets.length) throw new Error("A workbook needs at least one sheet.");
  const names = sheetNames(sheets.map((s) => s.name));
  const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
  const files = [
    { name: "[Content_Types].xml", text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' + sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("") + "</Types>" },
    { name: "_rels/.rels", text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
    { name: "xl/workbook.xml", text: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook ${NS} xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>` + names.map((n, i) => `<sheet name="${xmlEsc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("") + "</sheets></workbook>" },
    { name: "xl/_rels/workbook.xml.rels", text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("") + `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
    { name: "xl/styles.xml", text: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet ${NS}><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs></styleSheet>` },
    ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, text: sheetXml(s) })),
  ];
  return makeZip(files.map((f) => ({ name: f.name, data: enc.encode(f.text) })), when);
}
