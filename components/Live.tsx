"use client";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { useEffect, useState } from "react";
import { newId, send } from "./client";

/** 보고 있는 동안만 정해진 간격(초)으로 새 내용을 받습니다 */
export function Live({ every }: { every: number }) {
  const r = useRouter();
  useEffect(() => { const t = setInterval(() => document.visibilityState === "visible" && r.refresh(), every * 1000); return () => clearInterval(t); }, [every, r]);
  return null;
}
export function Toaster() {
  const [m, set] = useState("");
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const f = (e: Event) => { set((e as CustomEvent).detail); clearTimeout(t); t = setTimeout(() => set(""), 4000); };
    window.addEventListener("mes-toast", f);
    return () => { window.removeEventListener("mes-toast", f); clearTimeout(t); };
  }, []);
  return <div role="status" aria-live="polite">{m && <div className="toast">{m}</div>}</div>;
}
export function Nav({ items }: { items: [string, string][] }) {
  const p = usePathname();
  return <nav aria-label="메뉴">{items.map(([h, t]) => <Link key={h} href={h} aria-current={(h === "/" ? p === "/" : p.startsWith(h)) ? "page" : undefined}>{t}</Link>)}</nav>;
}
export function Logout() {
  return <button type="button" className="logout" onClick={async () => { await send("auth/logout", {}, newId()).catch(() => {}); location.href = "/login"; }}>로그아웃</button>;
}
export const PrintButton = () => <button type="button" className="btn main noprint" onClick={() => window.print()}>인쇄</button>;
export function Clock() {
  const [t, set] = useState("");
  useEffect(() => { const f = () => set(new Date().toLocaleTimeString("ko-KR", { timeZone: "Asia/Seoul", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })); f(); const i = setInterval(f, 5000); return () => clearInterval(i); }, []);
  return <time>{t}</time>;
}
