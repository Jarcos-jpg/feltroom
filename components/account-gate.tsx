"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import InstallApp from "./install-app";
import type { Account } from "../lib/account";

type Mode = "login" | "signup" | "recover";
type AccountReply = { user: Account | null; error?: string; recoveryCode?: string };

export async function accountRequest(body?: Record<string, unknown>): Promise<AccountReply> {
  const response = await fetch("/api/account", {
    method: body ? "POST" : "GET", cache: "no-store", credentials: "same-origin",
    headers: body ? { "Content-Type": "application/json", "X-Feltroom-Request": "1" } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json() as AccountReply;
  if (!response.ok) throw Error(data.error || "Could not connect. Try again.");
  return data;
}

export default function AccountGate({ children }: { children: (user: Account) => ReactNode }) {
  const [user, setUser] = useState<Account | null>(null);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<Mode>("login");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");
  const [pendingUser, setPendingUser] = useState<Account | null>(null);

  useEffect(() => {
    let active = true;
    async function check() {
      try {
        const data = await accountRequest();
        if (active) { setUser(data.user); setError(""); }
      } catch (err) {
        if (active) setError((err as Error).message);
      } finally {
        if (active) setLoading(false);
      }
    }
    const expired = () => {
      setUser(null);
      setError("Please log in to continue.");
    };
    check();
    window.addEventListener("focus", check);
    window.addEventListener("feltroom-session-ended", expired);
    return () => {
      active = false;
      window.removeEventListener("focus", check);
      window.removeEventListener("feltroom-session-ended", expired);
    };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    if (mode !== "login" && fields.get("password") !== fields.get("confirm")) {
      setError("The passwords do not match.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const data = await accountRequest({
        action: mode, username: fields.get("username"), password: fields.get("password"),
        displayName: fields.get("displayName"), recoveryCode: fields.get("recoveryCode"),
        legacyKey: localStorage.getItem("feltroom-device"),
      });
      localStorage.removeItem("feltroom-device");
      localStorage.removeItem("feltroom-name");
      if (data.recoveryCode) {
        setRecoveryCode(data.recoveryCode);
        setPendingUser(data.user);
      } else {
        setUser(data.user);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally { setBusy(false); }
  }

  if (!recoveryCode && user) return <div key={user.id}>{children(user)}</div>;

  return (
    <>
      <header><div className="bar"><div className="brand"><img src="/favicon.svg" alt=""/>Feltroom</div></div></header>
      <main className="authMain">
        <section className="sheet authCard">
          <div className="dialogbody">
            <span className="dialogSuit" aria-hidden="true">♠</span>
            <h1>{loading ? "Opening Feltroom…" : recoveryCode ? "Save your recovery code" : mode === "signup" ? "Create your account" : mode === "recover" ? "Reset your password" : "Welcome to Feltroom"}</h1>
            {loading ? <p>Checking your login.</p> : recoveryCode ? <>
              <p>Use this code with your username to reset a forgotten password. Save it somewhere private before continuing.</p>
              <label>Username<input readOnly value={pendingUser?.username || ""}/></label>
              <label>Recovery code<textarea readOnly rows={3} value={recoveryCode} onFocus={event=>event.target.select()}/></label>
              <button className="green wide" onClick={() => {
                setUser(pendingUser); setPendingUser(null); setRecoveryCode("");
              }}>I’ve saved my code · Continue</button>
            </> : <>
              <p>{mode === "signup" ? "Choose your login and the name everyone will see at the table." : mode === "recover" ? "Enter the recovery code you saved when creating your account." : "Log in for your tables, history and personal totals."}</p>
              <form onSubmit={submit} key={mode}>
                <label>Username<input name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} required pattern="[A-Za-z0-9_]{3,24}" maxLength={24} placeholder="e.g. harshal" /></label>
                {mode === "signup" && <label>Your name at the table<input name="displayName" autoComplete="nickname" required maxLength={24} placeholder="e.g. Harshal"/></label>}
                {mode === "recover" && <label>Recovery code<input name="recoveryCode" autoComplete="off" required maxLength={128}/></label>}
                <label>{mode === "recover" ? "New password" : "Password"}<input name="password" type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} minLength={mode === "login" ? undefined : 5} maxLength={128} required/></label>
                {mode !== "login" && <><p className="hint">Use at least 5 characters.</p><label>Confirm password<input name="confirm" type="password" autoComplete="new-password" required maxLength={128}/></label></>}
                {mode !== "recover" && <p className="hint">Your existing tables in this browser will be linked to this account.</p>}
                <button className="green wide" disabled={busy} type="submit">{busy ? "Please wait…" : mode === "signup" ? "Create account" : mode === "recover" ? "Reset password" : "Log in"}</button>
              </form>
              <div className="authLinks">
                <button className="txt" disabled={busy} onClick={() => { setMode(mode === "signup" ? "login" : "signup"); setError(""); }}>{mode === "signup" ? "Already have an account? Log in" : "Create an account"}</button>
                <button className="txt" disabled={busy} onClick={() => { setMode(mode === "recover" ? "login" : "recover"); setError(""); }}>{mode === "recover" ? "Back to log in" : "Forgot password?"}</button>
              </div>
            </>}
            {error && <p className="error" role="alert">{error}</p>}
          </div>
        </section>
        <footer><span>♠ Feltroom</span><InstallApp/></footer>
      </main>
    </>
  );
}
