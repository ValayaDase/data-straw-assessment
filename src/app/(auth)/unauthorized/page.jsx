import Link from "next/link";

export default function UnauthorizedPage() {
  return <main className="login-card"><span className="brand-mark">d</span><h1>Access not available</h1><p>Your account does not have access to this operations workspace. Contact an administrator for help.</p><Link className="button button-secondary" href="/login">Return to sign in</Link></main>;
}
