"use client";

import { useState } from "react";
import { signOutAndRedirect } from "@/lib/auth/client";

/**
 * Kolom username/password: TAMPILAN SAJA. Tanpa `name`, tanpa state, dan nilainya tidak pernah dibaca, jadi tidak
 * dikirim (juga saat JavaScript mati) atau disimpan. Tidak membuka apa pun: masuk hanya lewat Google di bawahnya.
 */
export function DisplayLogin() {
  const [told, setTold] = useState(false);
  return (
    <form onSubmit={(e) => { e.preventDefault(); setTold(true); }} noValidate autoComplete="off" aria-describedby="show_note">
      <div className="fld"><label htmlFor="d_user">Username</label><input className="in" id="d_user" autoComplete="off" autoCapitalize="none" spellCheck={false} /></div>
      <div className="fld"><label htmlFor="d_pw">Password</label><input className="in" id="d_pw" type="password" autoComplete="off" /></div>
      <div className="hint" id="show_note">For display only. Do not type a real password; nothing here is sent or saved.</div>
      <button className="btn" style={{ width: "100%", marginTop: 10, minHeight: 46 }} type="submit">Log in</button>
      <div role="status" className="sub" style={{ marginTop: told ? 8 : 0 }}>{told && "Password login is not available. The owner signs in with Google below."}</div>
    </form>
  );
}

/** Pilihan sadar menuju demo: juga menghapus sisa sesi/penanda perangkat, yang kalau tidak akan kembali ke halaman ini. */
export function ExploreDemo() {
  return <button type="button" className="btn" style={{ width: "100%", minHeight: 46, marginTop: 8 }} onClick={() => void signOutAndRedirect()}>Explore the demo</button>;
}
