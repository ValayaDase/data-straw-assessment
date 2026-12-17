"use client";

import { useEffect, useState } from "react";
import { getSession, signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import { ArrowRight, LockKeyhole } from "lucide-react";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [configurationError, setConfigurationError] = useState("");
  const [assessmentLogin, setAssessmentLogin] = useState(null);

  useEffect(() => {
    fetch("/api/configuration", { cache: "no-store" })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) setConfigurationError(result.error || "Server configuration is incomplete.");
        else setAssessmentLogin(result.assessmentLogin || null);
      })
      .catch(() => setConfigurationError("Could not check MongoDB Atlas configuration. Restart the server and try again."));
  }, []);

  async function loginWithCredentials(loginEmail, loginPassword) {
    setBusy(true);
    setError("");
    try {
      const result = await signIn("credentials", { email: loginEmail, password: loginPassword, redirect: false });
      if (result?.error) {
        setError("That email and password don’t match.");
        return;
      }
      const session = await getSession();
      router.push(session?.user?.role === "Employee" ? "/my-schedule" : "/dashboard");
    } catch {
      setError("Sign-in could not reach the server. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function submit(event) {
    event.preventDefault();
    await loginWithCredentials(email, password);
  }

  return <main className="login-card"><a href="/dashboard" className="brand-lockup"><span className="brand-mark">d</span><span className="brand-name">datastraw<span>.</span></span></a><div className="login-icon"><LockKeyhole size={18}/></div><h1>Welcome back</h1><p>Sign in to your operations workspace.</p>{assessmentLogin&&<section className="assessment-login"><strong>Assessment credentials</strong><span>Email: {assessmentLogin.email}</span><span>Password: {assessmentLogin.password}</span><button type="button" className="button button-secondary" disabled={busy||Boolean(configurationError)} onClick={()=>loginWithCredentials(assessmentLogin.email,assessmentLogin.password)}>Use assessment account <ArrowRight size={14}/></button></section>}<form onSubmit={submit}><label>Email address<input type="email" value={email} onChange={(event)=>setEmail(event.target.value)} required autoComplete="username"/></label><label>Password<input type="password" value={password} onChange={(event)=>setPassword(event.target.value)} required autoComplete="current-password"/></label>{configurationError&&<p className="login-error" role="alert">{configurationError}</p>}{error&&<p className="login-error" role="alert">{error}</p>}<button className="button button-primary login-submit" disabled={busy||Boolean(configurationError)}>{busy?"Signing in":"Sign in"}<ArrowRight size={15}/></button></form><small>Employees: use the login details provided by your company. Need access? Contact your Super Admin.</small></main>;
}
