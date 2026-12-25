"use client";

import { Icon } from "@/components/ui/icon";

/**
 * Halaman masuk demo portofolio: TAMPILAN SAJA. Kolom sengaja tanpa `name`, tanpa state, dan tanpa handler yang
 * membaca nilainya, jadi isian tidak dikirim (juga saat JavaScript mati) atau disimpan. Kedua tombol hanya membuka demo.
 */
const open = () => window.location.assign("/overview");

export function ShowcaseLogin() {
  return (
    <main className="login">
      <div className="lcard">
        <div className="logo" style={{ padding: "0 0 18px" }}><b>L</b><div>LIFLOO<small>Live better. Track everything.</small></div></div>
        <h1 style={{ fontSize: 22, letterSpacing: "-.6px", marginBottom: 12 }}>Log in</h1>
        <div className="al wn" role="note" id="demo_note"><Icon name="alert" size={16} /><div><b>This is a demo.</b> Do not type a real password. Nothing you enter is checked, sent or saved, and both buttons simply open the demo.</div></div>
        <form action="/overview" onSubmit={(e) => { e.preventDefault(); open(); }} noValidate autoComplete="off" aria-describedby="demo_note">
          <div className="fld"><label htmlFor="d_user">Username</label><input className="in" id="d_user" autoComplete="off" autoCapitalize="none" spellCheck={false} /></div>
          <div className="fld"><label htmlFor="d_pw">Password</label><input className="in" id="d_pw" type="password" autoComplete="off" /></div>
          <button className="btn pri" style={{ width: "100%", marginTop: 8, minHeight: 46 }} type="submit">Log in</button>
        </form>
        <p className="sub" style={{ textAlign: "center", margin: "10px 0" }}>or</p>
        <button className="btn" style={{ width: "100%", minHeight: 46 }} type="button" onClick={open}>Continue with Google</button>
        <p className="sub" style={{ marginTop: 14, borderTop: "1px solid var(--bd)", paddingTop: 12 }}>No Google sign-in starts here. The real app is private and only its owner can sign in.</p>
      </div>
    </main>
  );
}
