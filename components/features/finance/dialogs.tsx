"use client";

import { useCallback } from "react";
import { Alert } from "@/components/ui/blocks";
import { SelectField, TextField, type Errors } from "@/components/modal/form";
import { useDialog } from "@/components/modal/dialog-provider";
import { useApp } from "@/components/providers/app-provider";
import { useToast } from "@/components/providers/toast";
import {
  accountBalance, isValidDate, monthOf, parseAmount, rp, spentInCategory,
  type Account, type AccountType, type Transaction,
} from "@/lib/domain";

const ACC_TYPES: AccountType[] = ["Bank", "Tunai", "E-wallet", "Tabungan", "Investasi"];

export function useFinanceDialogs() {
  const { data, repos, refresh, today } = useApp();
  const dlg = useDialog();
  const toast = useToast();
  const accName = useCallback((id?: string) => data.accounts.find((a) => a.id === id)?.name ?? "?", [data.accounts]);
  const accOpts = useCallback((cur?: string): [string, string][] =>
    data.accounts.filter((a) => !a.archived || a.id === cur).map((a) => [a.id, a.name]), [data.accounts]);
  const catsOf = useCallback((k: "income" | "expense") => data.categories.filter((c) => c.kind === k), [data.categories]);

  function txDialog(id?: string, kind: "income" | "expense" = "expense") {
    const ex = id ? data.transactions.find((t) => t.id === id) : undefined;
    const k0 = (ex?.kind === "income" ? "income" : ex?.kind === "expense" ? "expense" : kind);
    dlg.open({
      title: ex ? "Ubah transaksi" : kind === "income" ? "Catat pemasukan" : "Catat pengeluaran",
      submit: ex ? "Simpan perubahan" : "Simpan transaksi",
      initial: ex
        ? { type: k0, date: ex.date, amt: String(ex.amount), acc: ex.accountId, cat: ex.category, sub: ex.subcategory, note: ex.note }
        : { type: k0, date: today, amt: "", acc: "a1", cat: catsOf(k0)[0].name, sub: "", note: "" },
      render: (f) => {
        const type = f.str("type") === "income" ? "income" : "expense";
        const cat = data.categories.find((c) => c.name === f.str("cat"));
        return (
          <>
            <SelectField name="type" label="Jenis" options={[["expense", "Pengeluaran"], ["income", "Pemasukan"]]}
              onValueChange={(v, ff) => ff.patch({ cat: catsOf(v === "income" ? "income" : "expense")[0].name, sub: "" })} />
            <div className="row2">
              <TextField name="date" label="Tanggal" type="date" req />
              <TextField name="amt" label="Nominal (Rp)" req num placeholder="150000" hint="Angka saja, contoh 150000 atau 150.000" />
            </div>
            <SelectField name="acc" label="Akun" req options={accOpts(ex?.accountId)} />
            <div className="row2">
              <SelectField name="cat" label="Kategori" req options={catsOf(type).map((c) => c.name)} onValueChange={(_, ff) => ff.patch({ sub: "" })} />
              <SelectField name="sub" label="Subkategori" options={[["", "— Tanpa —"], ...(cat?.subcategories ?? [])]} />
            </div>
            <TextField name="note" label="Catatan" placeholder="Opsional" />
          </>
        );
      },
      onSubmit: async (d) => {
        const e: Errors = {};
        const date = String(d.date), type = d.type === "income" ? "income" : "expense";
        if (!isValidDate(date)) e.date = "Tanggal tidak valid. Gunakan format tanggal yang benar.";
        const a = parseAmount(d.amt);
        if (isNaN(a)) e.amt = "Nominal wajib diisi dengan angka, contoh 150000.";
        else if (a <= 0) e.amt = "Nominal harus lebih dari 0. Untuk uang keluar, pilih jenis Pengeluaran.";
        if (!d.acc) e.acc = "Pilih akun.";
        if (!d.cat) e.cat = "Pilih kategori.";
        if (Object.keys(e).length) return e;
        const rec = { date, kind: type, amount: Math.round(a), accountId: String(d.acc), category: String(d.cat), subcategory: String(d.sub || ""), note: String(d.note).trim() } as const;
        const projected: Transaction[] = ex
          ? data.transactions.map((t) => (t.id === ex.id ? { ...t, ...rec, toAccountId: undefined } : t))
          : [...data.transactions, { id: "new", ...rec }];
        if (ex) await repos.transactions.update(ex.id, { ...rec, toAccountId: undefined });
        else await repos.transactions.create(rec);
        await refresh();
        const acc = data.accounts.find((x) => x.id === rec.accountId)!;
        const bud = data.budgets.find((b) => b.category === rec.category && b.month === monthOf(rec.date));
        const extra = type === "expense" && bud ? ` · anggaran ${rec.category} ${Math.round((spentInCategory(projected, rec.category, monthOf(rec.date)) / bud.amount) * 100)}%` : "";
        toast(`${type === "income" ? "Pemasukan" : "Pengeluaran"} ${rp(rec.amount)} tersimpan. Saldo ${acc.name} ${rp(accountBalance(acc, projected))}${extra}`);
      },
    });
  }

  function transferDialog() {
    dlg.open({
      title: "Transfer antar-akun", submit: "Simpan transfer",
      initial: { date: today, from: "a1", to: "a4", amt: "", note: "" },
      render: () => (
        <>
          <Alert kind="inf" icon="info" style={{ marginBottom: 12 }}>Transfer tidak dihitung sebagai pemasukan atau pengeluaran.</Alert>
          <div className="row2">
            <SelectField name="from" label="Dari akun" req options={accOpts()} />
            <SelectField name="to" label="Ke akun" req options={accOpts()} />
          </div>
          <div className="row2">
            <TextField name="date" label="Tanggal" type="date" req />
            <TextField name="amt" label="Nominal (Rp)" req num />
          </div>
          <TextField name="note" label="Catatan" placeholder="Opsional" />
        </>
      ),
      onSubmit: async (d) => {
        const e: Errors = {};
        const from = String(d.from), to = String(d.to);
        if (!isValidDate(String(d.date))) e.date = "Tanggal tidak valid.";
        const a = parseAmount(d.amt);
        const fromAcc = data.accounts.find((x) => x.id === from);
        if (isNaN(a) || a <= 0) e.amt = "Nominal harus berupa angka lebih dari 0.";
        else if (from !== to && fromAcc && a > accountBalance(fromAcc, data.transactions)) e.amt = `Saldo akun asal tidak cukup (tersedia ${rp(accountBalance(fromAcc, data.transactions))}).`;
        if (from === to) e.to = "Akun tujuan harus berbeda dari akun asal.";
        if (Object.keys(e).length) return e;
        await repos.transactions.create({ date: String(d.date), kind: "transfer", amount: Math.round(a), accountId: from, toAccountId: to, category: "", subcategory: "", note: String(d.note).trim() || "Transfer" });
        await refresh();
        toast(`Transfer ${rp(a)} tersimpan: ${accName(from)} → ${accName(to)}`);
      },
    });
  }

  function accountDialog(id?: string) {
    const a: Account | undefined = id ? data.accounts.find((x) => x.id === id) : undefined;
    dlg.open({
      title: a ? "Ubah akun" : "Tambah akun", submit: "Simpan",
      initial: a ? { name: a.name, type: a.type, open: String(a.openingBalance) } : { name: "", type: "Bank", open: "0" },
      render: () => (
        <>
          <TextField name="name" label="Nama akun" req />
          <SelectField name="type" label="Jenis" options={ACC_TYPES} />
          <TextField name="open" label="Saldo awal (Rp)" req num hint="Saldo akun = saldo awal + transaksi terkait." />
        </>
      ),
      onSubmit: async (d) => {
        const e: Errors = {};
        const name = String(d.name).trim();
        if (!name) e.name = "Nama akun wajib diisi.";
        else if (data.accounts.some((x) => x.id !== id && x.name.toLowerCase() === name.toLowerCase())) e.name = "Nama akun sudah dipakai.";
        const o = parseAmount(d.open);
        if (isNaN(o) || o < 0) e.open = "Saldo awal harus angka 0 atau lebih.";
        if (Object.keys(e).length) return e;
        const rec = { name, type: d.type as AccountType, openingBalance: Math.round(o) };
        if (a) await repos.accounts.update(a.id, rec);
        else await repos.accounts.create(rec);
        await refresh();
        toast("Akun tersimpan");
      },
    });
  }

  function budgetDialog(category?: string) {
    const month = "2026-12";
    const existing = category ? data.budgets.find((b) => b.category === category && b.month === month) : undefined;
    const free = data.categories.filter((c) => c.kind === "expense" && !data.budgets.some((b) => b.category === c.name && b.month === month)).map((c) => c.name);
    dlg.open({
      title: category ? "Ubah anggaran" : "Tetapkan anggaran", submit: "Simpan",
      initial: { cat: category ?? free[0] ?? "", amt: existing ? String(existing.amount) : "" },
      render: () => (
        <>
          {category
            ? <div className="fld"><span className="lbl">Kategori</span><b>{category}</b></div>
            : <SelectField name="cat" label="Kategori" req options={free} />}
          <div className="hint" style={{ marginBottom: 10 }}>Periode: Desember 2026</div>
          <TextField name="amt" label="Anggaran (Rp)" req num />
        </>
      ),
      onSubmit: async (d) => {
        const a = parseAmount(d.amt);
        if (isNaN(a) || a <= 0) return { amt: "Anggaran harus angka lebih dari 0." };
        await repos.budgets.upsert({ month, category: String(d.cat), amount: Math.round(a) });
        await refresh();
        toast(`Anggaran ${d.cat} diperbarui: ${rp(a)}`);
      },
    });
  }

  function categoryDialog(sub = false) {
    dlg.open({
      title: sub ? "Tambah subkategori" : "Tambah kategori", submit: "Simpan",
      initial: { t: "expense", name: "", c: data.categories[0].name },
      render: () => (
        <>
          {sub
            ? <SelectField name="c" label="Kategori induk" options={data.categories.map((c): [string, string] => [c.name, `${c.name} (${c.kind === "income" ? "pemasukan" : "pengeluaran"})`])} />
            : <SelectField name="t" label="Jenis" options={[["expense", "Pengeluaran"], ["income", "Pemasukan"]]} />}
          <TextField name="name" label="Nama" req />
        </>
      ),
      onSubmit: async (d) => {
        const n = String(d.name).trim();
        if (!n) return { name: "Nama wajib diisi." };
        if (sub) {
          const c = data.categories.find((x) => x.name === d.c)!;
          if (c.subcategories.some((x) => x.toLowerCase() === n.toLowerCase())) return { name: "Subkategori sudah ada." };
          await repos.categories.addSubcategory(c.name, n);
        } else {
          if (data.categories.some((x) => x.name.toLowerCase() === n.toLowerCase())) return { name: "Kategori sudah ada." };
          await repos.categories.create({ name: n, kind: d.t === "income" ? "income" : "expense", subcategories: [] });
        }
        await refresh();
        toast("Tersimpan");
      },
    });
  }

  return { txDialog, transferDialog, accountDialog, budgetDialog, categoryDialog, accName };
}

