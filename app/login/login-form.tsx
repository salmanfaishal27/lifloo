"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/ui/icon";
import { TextField } from "@/components/modal/form";
import { useDialog } from "@/components/modal/dialog-provider";
import { useToast } from "@/components/providers/toast";
import { startDemoSession } from "@/lib/auth/demo-session";

/**
 * ⚠️ Formulir masuk SIMULASI. Autentikasi nyata (Google Sign-In satu email) belum dibuat.
 * Aturan demo (sama dengan mockup): kata sandi apa saja ≥ 8 karakter diterima;
 * mengetik "salah" menampilkan pesan gagal dan menghabiskan 3 percobaan. Tidak ada
 * kredensial yang diperiksa atau disimpan.
 */
export function LoginForm({ loggedOut }: { loggedOut: boolean }) {
  const router = useRouter();
  const dlg = useDialog();
  const toast = useToast();
  const [user, setUser] = useState("owner");
  const [pw, setPw] = useState("");
  const [show, setShow] = useState(false);
  const [errs, setErrs] = useState<{ user?: string; pw?: string; all?: string }>({});
  const tries = useRef(3);
  const userRef = useRef<HTMLInputElement>(null);
  const pwRef = useRef<HTMLInputElement>(null);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (tries.current <= 0) {
      setErrs({ all: "Terlalu banyak percobaan gagal. Tunggu 30 detik, lalu coba lagi. (Mockup: muat ulang halaman.)" });
      return;
    }
    const er: typeof errs = {};
    if (!user.trim()) er.user = "Nama pengguna wajib diisi.";
    if (!pw) er.pw = "Kata sandi wajib diisi.";
    else if (pw.length < 8) er.pw = "Kata sandi minimal 8 karakter.";
    else if (pw === "salah") {
      tries.current--;
      er.all = tries.current > 0
        ? `Nama pengguna atau kata sandi salah. ${tries.current} percobaan tersisa.`
        : "Terlalu banyak percobaan gagal. Tunggu 30 detik, lalu coba lagi. (Mockup: muat ulang halaman.)";
    }
    if (Object.keys(er).length) {
      setErrs(er);
      setTimeout(() => (er.user ? userRef.current : pwRef.current)?.focus(), 0);
      return;
    }
    startDemoSession();
    toast("Selamat datang kembali.", "shield");
    router.push("/overview");
  }

  function forgot() {
    dlg.open({
      title: "Reset kata sandi", submit: "Kirim tautan reset", initial: { email: "" },
      nofoot: (f) => f.str("sent") === "1",
      render: (f) => f.str("sent") === "1" ? (
        <>
          <div className="al ok"><Icon name="check" size={16} /><div>Jika email terdaftar, tautan reset berlaku 30 menit telah dikirim. Periksa kotak masuk Anda.</div></div>
          <div className="df"><button className="btn pri" type="button" onClick={f.close}>Tutup</button></div>
        </>
      ) : (
        <>
          <p className="sub" style={{ marginBottom: 10 }}>Tautan reset dikirim ke email pemilik yang terdaftar. (Simulasi — tidak ada email yang dikirim.)</p>
          <TextField name="email" label="Email pemilik" type="email" req />
        </>
      ),
      onSubmit: (d, f) => {
        if (!/^\S+@\S+\.\S+$/.test(String(d.email))) return { email: "Masukkan alamat email yang valid, contoh nama@domain.com." };
        f.patch({ sent: "1" });
        return "keep";
      },
    });
  }

  return (
    <main className="login">
      <div className="lcard">
        <div className="logo" style={{ padding: "0 0 18px" }}><b>L</b><div>LIFLOO<small>Live better. Track everything.</small></div></div>
        <h1 style={{ fontSize: 22, letterSpacing: "-.6px", marginBottom: 4 }}>Masuk</h1>
        <p className="sub" style={{ marginBottom: 18, fontSize: 13 }}>Aplikasi pribadi. Data hanya dapat diakses oleh pemilik.</p>
        {loggedOut && <div className="al ok" role="status"><Icon name="out" size={16} /><div>Anda telah keluar. Sesi di perangkat ini diakhiri.</div></div>}
        {errs.all && <div className="al" role="alert"><Icon name="alert" size={16} /><div>{errs.all}</div></div>}
        <form onSubmit={submit} noValidate>
          <div className="fld">
            <label htmlFor="f_user">Nama pengguna <span className="req" aria-hidden="true">*</span></label>
            <input ref={userRef} className="in" id="f_user" name="user" required value={user} onChange={(e) => setUser(e.target.value)}
              aria-invalid={errs.user ? true : undefined} aria-describedby={errs.user ? "f_user_e" : undefined} autoComplete="username" />
            {errs.user && <div className="err" id="f_user_e"><Icon name="alert" size={14} /><span>{errs.user}</span></div>}
          </div>
          <div className="fld">
            <label htmlFor="f_pw">Kata sandi <span className="req" aria-hidden="true">*</span></label>
            <div style={{ position: "relative" }}>
              <input ref={pwRef} className="in" id="f_pw" name="pw" type={show ? "text" : "password"} autoComplete="current-password" required value={pw}
                onChange={(e) => setPw(e.target.value)} aria-invalid={errs.pw ? true : undefined} aria-describedby={errs.pw ? "f_pw_e" : undefined} style={{ paddingRight: 52 }} />
              <button type="button" className="ibtn" onClick={() => setShow((s) => !s)} aria-label={`${show ? "Sembunyikan" : "Tampilkan"} kata sandi`} aria-pressed={show}
                style={{ position: "absolute", right: 0, top: 0 }}><Icon name={show ? "eyeoff" : "eye"} size={18} /></button>
            </div>
            {errs.pw && <div className="err" id="f_pw_e"><Icon name="alert" size={14} /><span>{errs.pw}</span></div>}
            <div className="hint">Demo: isi kata sandi apa saja minimal 8 karakter. Ketik &quot;salah&quot; untuk melihat pesan gagal masuk.</div>
          </div>
          <label className="chk"><input type="checkbox" name="trust" /> Percayai perangkat ini selama 30 hari</label>
          <button className="btn pri" style={{ width: "100%", marginTop: 8, minHeight: 46 }} type="submit">Masuk</button>
        </form>
        <div style={{ display: "flex", justifyContent: "space-between", marginTop: 14, fontSize: 13, gap: 8, flexWrap: "wrap" }}>
          <button type="button" className="btn sm" style={{ border: 0, paddingLeft: 0 }} onClick={forgot}>Lupa kata sandi?</button>
          <span className="sub" style={{ display: "flex", gap: 6, alignItems: "center" }}><Icon name="shield" size={14} />Sesi aman · HTTPS</span>
        </div>
        <p className="sub" style={{ marginTop: 14, borderTop: "1px solid var(--bd)", paddingTop: 12 }}>
          Mode simulasi: autentikasi nyata (Google Sign-In satu email) belum dibuat. Opsi masuk dengan passkey: keputusan terbuka.
        </p>
      </div>
    </main>
  );
}
