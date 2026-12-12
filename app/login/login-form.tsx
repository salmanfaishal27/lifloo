"use client";

import { useRef, useState } from "react";
import { Icon } from "@/components/ui/icon";
import { TextField } from "@/components/modal/form";
import { useDialog } from "@/components/modal/dialog-provider";
import { startDemoSession } from "@/lib/auth/demo-session";

/**
 * ⚠️ Formulir masuk SIMULASI. Autentikasi nyata (Google Sign-In satu email) belum dibuat.
 * Aturan demo (sama dengan mockup): kata sandi apa saja ≥ 8 karakter diterima;
 * mengetik "wrong" menampilkan pesan gagal dan menghabiskan 3 percobaan. Tidak ada
 * kredensial yang diperiksa atau disimpan.
 */
export function LoginForm({ loggedOut }: { loggedOut: boolean }) {
  const dlg = useDialog();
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
      setErrs({ all: "Too many failed attempts. Wait 30 seconds, then try again. (Mockup: reload the page.)" });
      return;
    }
    const er: typeof errs = {};
    if (!user.trim()) er.user = "Username is required.";
    if (!pw) er.pw = "Password is required.";
    else if (pw.length < 8) er.pw = "Password must be at least 8 characters.";
    else if (pw === "wrong") {
      tries.current--;
      er.all = tries.current > 0
        ? `Incorrect username or password. ${tries.current} ${tries.current === 1 ? "attempt" : "attempts"} left.`
        : "Too many failed attempts. Wait 30 seconds, then try again. (Mockup: reload the page.)";
    }
    if (Object.keys(er).length) {
      setErrs(er);
      setTimeout(() => (er.user ? userRef.current : pwRef.current)?.focus(), 0);
      return;
    }
    startDemoSession();
    // Navigasi penuh (bukan router.push): cache router bisa menyimpan redirect guard ke /login.
    window.location.assign("/overview");
  }

  function forgot() {
    dlg.open({
      title: "Reset password", submit: "Send reset link", initial: { email: "" },
      nofoot: (f) => f.str("sent") === "1",
      render: (f) => f.str("sent") === "1" ? (
        <>
          <div className="al ok"><Icon name="check" size={16} /><div>If the email is registered, a reset link valid for 30 minutes has been sent. Check your inbox.</div></div>
          <div className="df"><button className="btn pri" type="button" onClick={f.close}>Close</button></div>
        </>
      ) : (
        <>
          <p className="sub" style={{ marginBottom: 10 }}>The reset link is sent to the registered owner email. (Simulation — no email is sent.)</p>
          <TextField name="email" label="Owner email" type="email" req />
        </>
      ),
      onSubmit: (d, f) => {
        if (!/^\S+@\S+\.\S+$/.test(String(d.email))) return { email: "Enter a valid email address, e.g. name@domain.com." };
        f.patch({ sent: "1" });
        return "keep";
      },
    });
  }

  return (
    <main className="login">
      <div className="lcard">
        <div className="logo" style={{ padding: "0 0 18px" }}><b>L</b><div>LIFLOO<small>Live better. Track everything.</small></div></div>
        <h1 style={{ fontSize: 22, letterSpacing: "-.6px", marginBottom: 4 }}>Sign in</h1>
        <p className="sub" style={{ marginBottom: 18, fontSize: 13 }}>A private app. Data is accessible to the owner only.</p>
        {loggedOut && <div className="al ok" role="status"><Icon name="out" size={16} /><div>You have signed out. The session on this device has ended.</div></div>}
        {errs.all && <div className="al" role="alert"><Icon name="alert" size={16} /><div>{errs.all}</div></div>}
        <form onSubmit={submit} noValidate>
          <div className="fld">
            <label htmlFor="f_user">Username <span className="req" aria-hidden="true">*</span></label>
            <input ref={userRef} className="in" id="f_user" name="user" required value={user} onChange={(e) => setUser(e.target.value)}
              aria-invalid={errs.user ? true : undefined} aria-describedby={errs.user ? "f_user_e" : undefined} autoComplete="username" />
            {errs.user && <div className="err" id="f_user_e"><Icon name="alert" size={14} /><span>{errs.user}</span></div>}
          </div>
          <div className="fld">
            <label htmlFor="f_pw">Password <span className="req" aria-hidden="true">*</span></label>
            <div style={{ position: "relative" }}>
              <input ref={pwRef} className="in" id="f_pw" name="pw" type={show ? "text" : "password"} autoComplete="current-password" required value={pw}
                onChange={(e) => setPw(e.target.value)} aria-invalid={errs.pw ? true : undefined} aria-describedby={errs.pw ? "f_pw_e" : undefined} style={{ paddingRight: 52 }} />
              <button type="button" className="ibtn" onClick={() => setShow((s) => !s)} aria-label={`${show ? "Hide" : "Show"} password`} aria-pressed={show}
                style={{ position: "absolute", right: 0, top: 0 }}><Icon name={show ? "eyeoff" : "eye"} size={18} /></button>
            </div>
            {errs.pw && <div className="err" id="f_pw_e"><Icon name="alert" size={14} /><span>{errs.pw}</span></div>}
            <div className="hint">Demo: enter any password of at least 8 characters. Type &quot;wrong&quot; to see the sign-in failure message.</div>
          </div>
          <label className="chk"><input type="checkbox" name="trust" /> Trust this device for 30 days</label>
          <button className="btn pri" style={{ width: "100%", marginTop: 8, minHeight: 46 }} type="submit">Sign in</button>
        </form>
        <div style={{ display: "flex", justifyContent: "space-between", marginTop: 14, fontSize: 13, gap: 8, flexWrap: "wrap" }}>
          <button type="button" className="btn sm" style={{ border: 0, paddingLeft: 0 }} onClick={forgot}>Forgot password?</button>
          <span className="sub" style={{ display: "flex", gap: 6, alignItems: "center" }}><Icon name="shield" size={14} />Secure session · HTTPS</span>
        </div>
        <p className="sub" style={{ marginTop: 14, borderTop: "1px solid var(--bd)", paddingTop: 12 }}>
          Simulation mode: real authentication (single-email Google Sign-In) is not built yet. Passkey sign-in: open decision.
        </p>
      </div>
    </main>
  );
}
