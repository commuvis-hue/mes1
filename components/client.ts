"use client";
export const newId = () => (crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join(""));
export const toast = (m: string) => window.dispatchEvent(new CustomEvent("mes-toast", { detail: m }));
export class Offline extends Error {}
export class Refused extends Error { constructor(m: string, public status: number) { super(m); } }

export async function send(path: string, body: object, requestId: string) {
  let r: Response;
  const stop = new AbortController(), t = setTimeout(() => stop.abort(), 20000);
  try {
    r = await fetch(`/api/${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, requestId }), signal: stop.signal });
  } catch { throw new Offline("서버에 연결하지 못했습니다"); } finally { clearTimeout(t); }
  const j = await r.json().catch(() => null);
  if (!r.ok || !j) {
    if (r.status >= 500) throw new Offline(j?.error ?? "서버가 응답하지 않습니다");
    throw new Refused(j?.error ?? "저장하지 못했습니다", r.status);
  }
  return j as Record<string, any>;
}

/* 현장 태블릿의 전송 대기함: 통신이 끊기면 저장해 두었다가 순서대로 보냅니다 */
export type Job = { id: string; user: number; path: string; body: Record<string, any>; label: string; error?: string };
const KEY = "mes-queue";
let memory: Job[] = [];
export function readQueue(): Job[] {
  try { return JSON.parse(localStorage.getItem(KEY) ?? "[]"); } catch { return memory; }
}
export function writeQueue(q: Job[]) {
  memory = q;
  try { localStorage.setItem(KEY, JSON.stringify(q)); } catch { /* 저장소를 못 쓰면 이 화면이 열려 있는 동안만 보관 */ }
  window.dispatchEvent(new Event("mes-queue"));
}
let busy = false;
/** 대기 중인 요청을 보내고, 하나라도 처리했으면 true */
export async function flush(user: number) {
  if (busy) return false;
  busy = true;
  let did = false;
  try {
    for (;;) {
      const j = readQueue().find((x) => x.user === user && !x.error);
      if (!j) break;
      try {
        await send(j.path, j.body, j.id);
        writeQueue(readQueue().filter((x) => x.id !== j.id));
        did = true;
      } catch (e) {
        if (e instanceof Refused && e.status !== 401) { writeQueue(readQueue().map((x) => (x.id === j.id ? { ...x, error: e.message } : x))); did = true; }
        else break;
      }
    }
  } finally { busy = false; }
  return did;
}
