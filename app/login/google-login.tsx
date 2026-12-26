import Link from "next/link";
import { Icon } from "@/components/ui/icon";
import { signInWithGoogle } from "./actions";
import { DisplayLogin, ExploreDemo } from "./display-login";

/** Login nyata: hanya tombol Google. Kolom username/password sekadar tampilan (display-login.tsx). */
export function GoogleLogin({ loggedOut, expired, failed, next }: { loggedOut: boolean; expired: boolean; failed: boolean; next: string }) {
  return (
    <main className="login">
      <div className="lcard">
        <div className="logo" style={{ padding: "0 0 18px" }}><b>L</b><div>LIFLOO<small>Live better. Track everything.</small></div></div>
        <h1 style={{ fontSize: 22, letterSpacing: "-.6px", marginBottom: 4 }}>Log in</h1>
        <p className="sub" style={{ marginBottom: 18, fontSize: 13 }}>A private app. Only the owner can log in.</p>
        {loggedOut && <div className="al ok" role="status"><Icon name="out" size={16} /><div>You have signed out. The session on this device has ended.</div></div>}
        {expired && <div className="al" role="status"><Icon name="alert" size={16} /><div>Your session has expired. Please sign in again.</div></div>}
        {failed && <div className="al" role="alert"><Icon name="alert" size={16} /><div>We couldn&apos;t sign you in with that Google account. LIFLOO is a private app for its owner only. Try again, or use a different account.</div></div>}
        <DisplayLogin />
        <p className="sub" style={{ textAlign: "center", margin: "10px 0 2px" }}>or</p>
        <form action={signInWithGoogle}>
          <input type="hidden" name="next" value={next} />
          <button className="btn pri" style={{ width: "100%", marginTop: 8, minHeight: 46 }} type="submit">Continue with Google</button>
        </form>
        <p className="sub" style={{ marginTop: 14, borderTop: "1px solid var(--bd)", paddingTop: 12, display: "flex", gap: 6, alignItems: "center" }}>
          <Icon name="shield" size={14} />Just looking? The demo uses invented data.
        </p>
        <ExploreDemo />
        <Link prefetch={false} href="/about" className="ab-login">About this project</Link>
      </div>
    </main>
  );
}
