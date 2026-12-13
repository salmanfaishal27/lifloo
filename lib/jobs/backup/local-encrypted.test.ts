import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateIdentity, identityToRecipient } from "age-encryption";
import { afterAll, describe, expect, it } from "vitest";
import type { DataSource, Row } from "../types";
import { parseBundle } from "./bundle";
import { renderLocalSummary } from "./cli";
import { loadConfig } from "./config";
import { assertRecipient, decryptWithIdentity, encryptForRecipient } from "./encrypt";
import { localRelPath, runLocalBackup } from "./local";
import { verifyAgainstManifest } from "./manifest";

const OWNER = "11111111-1111-4111-8111-111111111111";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SECRET_NAME = "Rekening-Rahasia-BCA-Salman";
const data: Record<string, Row[]> = {
  accounts: [{ id: id(1), owner_id: OWNER, name: SECRET_NAME, opening_balance: 1000, archived_at: null }],
  transactions: [
    { id: id(20), owner_id: OWNER, tx_date: "2026-01-05", type: "expense", account_id: id(1), category_id: null, amount: 300, archived_at: null, transfer_group_id: null },
    { id: id(21), owner_id: OWNER, tx_date: "2026-12-03", type: "expense", account_id: id(1), category_id: null, amount: 50, archived_at: null, transfer_group_id: null },
  ],
};
const source: DataSource = { async fetchPage(table, afterId, limit) {
  return [...(data[table] ?? [])].sort((a, b) => (String(a.id) < String(b.id) ? -1 : 1)).filter((r) => afterId === null || String(r.id) > afterId).slice(0, limit);
} };
const cfg = loadConfig({}, "20261212030300_x", "weekly");
const NOW = new Date("2026-12-13T20:00:00Z");
const dirs: string[] = [];
const tmp = () => { const d = mkdtempSync(join(tmpdir(), "lifloo-age-")); dirs.push(d); return d; };
afterAll(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });

async function keys() { const identity = await generateIdentity(); return { identity, recipient: await identityToRecipient(identity) }; }

describe("age encryption", () => {
  it("round trip: decrypts to the original bytes with the right key", async () => {
    const k = await keys();
    const plain = new TextEncoder().encode("halo dunia");
    const c = await encryptForRecipient(plain, k.recipient);
    expect(Buffer.from(await decryptWithIdentity(c, k.identity)).toString()).toBe("halo dunia");
    expect(Buffer.from(c).subarray(0, 21).toString()).toBe("age-encryption.org/v1"); // header format age standar
  });
  it("wrong key fails", async () => {
    const a = await keys(), b = await keys();
    const c = await encryptForRecipient(new Uint8Array([1, 2, 3]), a.recipient);
    await expect(decryptWithIdentity(c, b.identity)).rejects.toThrow();
  });
  it("rejects private keys and junk as recipient (and never echoes the value)", async () => {
    const k = await keys();
    expect(() => assertRecipient(k.identity)).toThrow(/KUNCI PRIVAT/);
    try { assertRecipient(k.identity); } catch (e) { expect(String((e as Error).message)).not.toContain(k.identity); }
    expect(() => assertRecipient("")).toThrow();
    expect(() => assertRecipient("age1abc")).toThrow();
    expect(assertRecipient(` ${k.recipient}\n`)).toBe(k.recipient);
  });
});

describe("local destination", () => {
  it("writes exactly one YYYY/lifloo-YYYY-MM-DD.age, no plaintext markers, restores with manifest + counts", async () => {
    const k = await keys(), out = tmp(), logs: string[] = [];
    const r = await runLocalBackup({ source, now: () => NOW, log: (m) => logs.push(m) }, cfg, { outDir: out, recipient: k.recipient });
    expect(r.relPath).toBe("2026/lifloo-2026-12-13.age");
    expect(readdirSync(out)).toEqual(["2026"]);
    expect(readdirSync(join(out, "2026"))).toEqual(["lifloo-2026-12-13.age"]); // tidak ada .tmp, csv, manifest teks polos
    const bytes = readFileSync(join(out, r.relPath));
    expect(statSync(join(out, r.relPath)).size).toBe(r.encryptedBytes);
    for (const marker of [SECRET_NAME, "Rekening", "accounts", OWNER, "opening_balance"]) expect(bytes.includes(Buffer.from(marker))).toBe(false);
    const b = parseBundle(await decryptWithIdentity(bytes, k.identity));
    expect(b.manifest.tables.accounts.rows).toBe(1);
    expect(b.manifest.tables.transactions.rows).toBe(2);
    expect(b.manifest.total_rows).toBe(3);
    expect(verifyAgainstManifest(b.manifest, b.tables)).toEqual([]);
    expect(logs.join("\n")).not.toContain(SECRET_NAME);
  });
  it("localRelPath uses UTC date and zero padding", () => {
    expect(localRelPath(new Date("2027-03-02T23:59:59Z"))).toBe("2027/lifloo-2027-03-02.age");
  });
  it("refuses without a valid recipient and writes nothing", async () => {
    const out = tmp();
    await expect(runLocalBackup({ source, now: () => NOW }, cfg, { outDir: out, recipient: "" })).rejects.toThrow(/AGE_RECIPIENT/);
    expect(readdirSync(out)).toEqual([]);
  });
  it("a second run on another day adds a new file and keeps the old one", async () => {
    const k = await keys(), out = tmp();
    await runLocalBackup({ source, now: () => NOW }, cfg, { outDir: out, recipient: k.recipient });
    await runLocalBackup({ source, now: () => new Date("2026-12-20T20:00:00Z") }, cfg, { outDir: out, recipient: k.recipient });
    expect(readdirSync(join(out, "2026")).sort()).toEqual(["lifloo-2026-12-13.age", "lifloo-2026-12-20.age"]);
  });
  it("secret values never appear in errors or the summary", async () => {
    const k = await keys(), out = tmp(), SECRET = "sb_secret_TOPSECRETVALUE123456";
    const failing: DataSource = { async fetchPage() { throw new Error(`HTTP 500 apikey=${SECRET}`); } };
    const err = await runLocalBackup({ source: failing, secrets: [SECRET] }, cfg, { outDir: out, recipient: k.recipient }).catch((e: Error) => e);
    expect((err as Error).message).not.toContain(SECRET);
    const r = await runLocalBackup({ source, now: () => NOW }, cfg, { outDir: out, recipient: k.recipient });
    const md = renderLocalSummary(r);
    expect(md).toContain("| accounts | 1 |");
    expect(md).not.toContain(SECRET_NAME);
    expect(md).not.toContain("balance");
    expect(md).not.toContain(k.recipient);
  });
});

describe("scripts", () => {
  const run = (script: string, args: string[]) => spawnSync(process.execPath, [join(process.cwd(), "scripts", script), ...args], { encoding: "utf8" });
  it("new-backup-key prints only the public key, writes the private key file, refuses to overwrite", () => {
    const dir = tmp(), f = join(dir, "k.agekey");
    const r = run("new-backup-key.mjs", [f]);
    expect(r.status).toBe(0);
    const file = readFileSync(f, "utf8");
    const priv = file.split("\n").find((l) => l.startsWith("AGE-SECRET-KEY-"))!;
    const pub = /# public key: (age1\S+)/.exec(file)![1];
    expect(r.stdout).toContain(pub);
    expect(r.stdout + r.stderr).not.toContain(priv);
    expect(r.stdout + r.stderr).not.toContain(priv.slice(15, 40));
    expect(r.stdout).toMatch(/PASSWORD MANAGER/);
    expect(r.stdout).toMatch(/HILANG/);
    const again = run("new-backup-key.mjs", [f]);
    expect(again.status).toBe(1);
    expect(readFileSync(f, "utf8")).toBe(file);
  });
  it("verify-backup prints counts and date range, never rows; wrong key fails quietly", async () => {
    const dir = tmp(), keyFile = join(dir, "k.agekey"), wrongFile = join(dir, "w.agekey");
    run("new-backup-key.mjs", [keyFile]); run("new-backup-key.mjs", [wrongFile]);
    const pub = /# public key: (age1\S+)/.exec(readFileSync(keyFile, "utf8"))![1];
    const out = tmp();
    const r = await runLocalBackup({ source, now: () => NOW }, cfg, { outDir: out, recipient: pub });
    const ok = run("verify-backup.mjs", [r.file, "--identity", keyFile]);
    expect(ok.status).toBe(0);
    expect(ok.stdout).toMatch(/accounts\s+1\s+ya/);
    expect(ok.stdout).toMatch(/transactions\s+2\s+ya/);
    expect(ok.stdout).toContain("2026-01-05 s/d 2026-12-03");
    expect(ok.stdout + ok.stderr).not.toContain(SECRET_NAME);
    expect(ok.stdout + ok.stderr).not.toContain("AGE-SECRET-KEY");
    const bad = run("verify-backup.mjs", [r.file, "--identity", wrongFile]);
    expect(bad.status).toBe(1);
    expect(bad.stdout + bad.stderr).not.toContain("AGE-SECRET-KEY");
    expect(existsSync(r.file)).toBe(true);
    writeFileSync(join(dir, "x"), "");
  });
});
