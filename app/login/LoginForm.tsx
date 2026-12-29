"use client";
import { type FormEvent, useState } from "react";
import Logo from "@/components/Logo";
import { newId, send } from "@/components/client";
export default function LoginForm() {
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  async function go(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); setBusy(true); setErr("");
    const f = new FormData(e.currentTarget);
    try { const r = await send("auth/login", { login: f.get("login"), password: f.get("password") }, newId()); location.href = r.go; }
    catch (x) { setErr((x as Error).message); setBusy(false); }
  }
  return (
    <form onSubmit={go}>
      <Logo /><h1>MES 로그인</h1>
      <div className="f"><label htmlFor="login">아이디</label><input id="login" name="login" autoComplete="username" autoCapitalize="none" required autoFocus /></div>
      <div className="f"><label htmlFor="pw">비밀번호</label><input id="pw" name="password" type="password" autoComplete="current-password" required /></div>
      {err && <p className="err" role="alert">{err}</p>}
      <button className="btn main" disabled={busy}>{busy ? "확인 중" : "로그인"}</button>
    </form>
  );
}
