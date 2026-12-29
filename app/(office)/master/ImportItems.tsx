"use client";
import { useRouter } from "next/navigation";
import { type ChangeEvent, useRef, useState } from "react";
import { newId, send, toast } from "@/components/client";
const cols: Record<string, string> = { 구분: "kind", 품번: "code", 품명: "name", 규격: "spec", 단위: "unit", 도면번호: "drawing_no", 도면개정: "drawing_rev", 안전재고: "safety_stock" };
export function parseCsv(s: string) {
  const out: string[][] = [[""]]; let q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i], r = out[out.length - 1];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { r[r.length - 1] += '"'; i++; } else q = false; } else r[r.length - 1] += c; }
    else if (c === '"') q = true; else if (c === ",") r.push(""); else if (c === "\n") out.push([""]); else if (c !== "\r") r[r.length - 1] += c;
  }
  return out.filter((r) => r.some((x) => x.trim()));
}
export default function ImportItems() {
  const dlg = useRef<HTMLDialogElement>(null), rid = useRef(""), router = useRouter();
  const [list, setList] = useState<any[]>([]), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  async function read(e: ChangeEvent<HTMLInputElement>) {
    setErr(""); setList([]); rid.current = newId();
    const f = e.target.files?.[0]; if (!f) return;
    const buf = await f.arrayBuffer();
    let t: string;
    try { t = new TextDecoder("utf-8", { fatal: true }).decode(buf); } catch { t = new TextDecoder("euc-kr").decode(buf); } // 엑셀의 일반 CSV는 euc-kr
    const [h, ...rs] = parseCsv(t.replace(/^\ufeff/, "")), keys = (h ?? []).map((x) => cols[x.replace(/\s/g, "")]);
    const missing = ["구분", "품번", "품명"].filter((k) => !keys.includes(cols[k]));
    if (missing.length) return setErr(`첫 줄에 ${missing.join(", ")} 칸이 필요합니다. 엑셀에서 CSV로 저장했는지 확인하세요`);
    setList(rs.map((r) => { const o: any = Object.fromEntries(keys.map((k, i) => [k, r[i]?.trim()]).filter(([k]) => k)); o.kind = o.kind === "제품" ? "product" : o.kind === "자재" ? "material" : ""; o.safety_stock = o.safety_stock?.replace(/,/g, ""); return o; }));
  }
  async function save() {
    setBusy(true); setErr("");
    try { const r = await send("items/import", { rows: list }, rid.current); dlg.current?.close(); toast(r.message); router.refresh(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  return <><button type="button" className="btn" onClick={() => { setList([]); setErr(""); dlg.current?.showModal(); }}>엑셀 일괄 등록</button>
    <dialog ref={dlg} aria-labelledby="imp"><form onSubmit={(e) => { e.preventDefault(); save(); }}><h2 id="imp">엑셀 일괄 등록</h2><p>엑셀에서 “CSV(쉼표로 분리)”로 저장한 파일을 고르세요. 품번이 이미 있으면 내용을 바꿉니다.</p><p><a href="/품목양식.csv" download>양식 내려받기</a></p>
      <input type="file" accept=".csv,text/csv" aria-label="CSV 파일" onChange={read} />{list.length > 0 && <p>{list.length}줄을 읽었습니다. 첫 줄: {list[0].code} {list[0].name}</p>}{err && <p className="err" role="alert">{err}</p>}
      <div className="acts"><button type="button" className="btn" onClick={() => dlg.current?.close()}>닫기</button><button className="btn main" disabled={!list.length || busy}>{busy ? "저장 중" : "등록"}</button></div></form></dialog></>;
}
