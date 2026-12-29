"use client";
import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useState } from "react";
import { newId, Offline, readQueue, send, toast, writeQueue } from "@/components/client";
import { n, opStatus } from "@/lib/labels";

type R = Record<string, any>;
export default function ShopOp({ o, user, may, eq, reasons, specs, mats }: { o: R; user: number; may: boolean; eq: R[]; reasons: R[]; specs: R[]; mats: R[] }) {
  const router = useRouter();
  const [good, setGood] = useState(0), [bad, setBad] = useState(0), [why, setWhy] = useState(0), [m, setM] = useState<R>({});
  const [pick, setPick] = useState<number>(o.equipment_id ?? 0), [stop, setStop] = useState(false), [err, setErr] = useState(""), [busy, setBusy] = useState(false), [wait, setWait] = useState(0), [pend, setPend] = useState("");
  useEffect(() => {
    const f = () => {
      const q = readQueue().filter((j) => j.user === user && !j.error && j.path.startsWith(`operations/${o.id}/`));
      setWait(q.reduce((s, j) => s + (j.path.endsWith("/results") ? Number(j.body.good || 0) + Number(j.body.defect || 0) : 0), 0));
      const st = q.findLast((j) => /\/(start|pause)$/.test(j.path));
      setPend(st ? (st.path.endsWith("start") ? "running" : "paused") : "");
    };
    f(); window.addEventListener("mes-queue", f); return () => window.removeEventListener("mes-queue", f);
  }, [o.id, user]);
  const status = pend || o.status, left = Math.max(0, o.avail - wait), running = status === "running";
  const redraw = (o.now_rev ?? "") !== (o.drawing_rev ?? ""), live = ["released", "running", "paused"].includes(o.wst);

  /** 바로 보내고, 통신이 안 되면 같은 요청 번호로 대기함에 넣습니다 */
  async function act(path: string, body: R, label: string, done: string, queue = true) {
    if (busy) return false;
    setBusy(true); setErr("");
    const id = newId();
    try {
      if (queue && readQueue().some((j) => j.user === user && !j.error)) throw new Offline(); // 앞선 입력이 남아 있으면 순서를 지킴
      await send(path, body, id);
      toast(done); router.refresh(); return true;
    } catch (e) {
      if (e instanceof Offline && queue) { writeQueue([...readQueue(), { id, user, path, body, label }]); toast("태블릿에 저장했습니다. 연결되면 보냅니다"); return true; }
      setErr((e as Error).message); return false;
    } finally { setBusy(false); }
  }
  async function result() {
    if (await act(`operations/${o.id}/results`, { good, defect: bad, defect_reason_id: bad ? why : null, measured: m }, `${o.process} 양품 ${good} 불량 ${bad}`, `양품 ${good}개${bad ? `, 불량 ${bad}개` : ""}를 저장했습니다`)) { setGood(0); setBad(0); setWhy(0); setM({}); }
  }
  async function material(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = e.currentTarget, d = new FormData(f);
    if (await act(`operations/${o.id}/materials`, { lot_no: d.get("lot"), qty: d.get("qty"), memo: d.get("memo") }, `자재 ${d.get("lot")}`, "자재 투입을 저장했습니다")) f.reset();
  }
  const step = (label: string, val: number, set: (x: number) => void, max: number) => (
    <div className="f"><label htmlFor={label}>{label}</label><div className="step"><button type="button" className="big" aria-label={`${label} 1 빼기`} disabled={val <= 0} onClick={() => set(val - 1)}>−</button><input id={label} inputMode="numeric" value={val} onFocus={(e) => e.target.select()} onChange={(e) => set(Math.min(max, Number(e.target.value.replace(/\D/g, "")) || 0))} /><button type="button" className="big" aria-label={`${label} 1 더하기`} disabled={val >= max} onClick={() => set(val + 1)}>+</button></div></div>
  );
  return (
    <>
      <section className="panel">
        <div className="head"><div><h1>{o.process} <span className="quiet">{o.item}</span></h1><p>{o.no}, {o.spec ?? "규격 없음"}, 납기 {o.due_date ?? "없음"}</p><p>도면 {o.drawing_no ?? "-"} {o.now_rev && `${o.now_rev} 개정`}{o.eq && `, 설비 ${o.eq}`}{o.worker && `, 담당 ${o.worker}`}</p></div><div><p className="left">{n(left)}<small>개 남음</small></p><p>{opStatus[status]}, 양품 {n(o.good)}{o.defect > 0 && `, 불량 ${n(o.defect)}`}</p></div></div>
      </section>
      {err && <p className="note bad" role="alert"><strong>{err}</strong></p>}
      {!may ? <p className="note">이 작업은 담당 작업자{o.is_inspection ? "나 품질 담당자" : ""}만 입력할 수 있습니다.</p> : !live || o.status === "done" ? <p className="note">이 공정은 끝났습니다.</p> : redraw ? (
        <section className="panel"><h2>도면이 {o.now_rev} 개정으로 바뀌었습니다</h2><p>새 도면을 보고, 치수가 달라졌으면 반장에게 알린 뒤 계속하세요.</p><button className="big pause" disabled={busy} onClick={() => act(`work-orders/${o.wo_id}/ack-drawing`, { rev: o.now_rev ?? "" }, "", "도면 확인을 저장했습니다", false)}>새 도면을 확인했습니다</button></section>
      ) : !running ? (
        <section className="panel">
          {eq.length > 0 && <div className="f"><span>사용할 설비</span><div className="tiles">{eq.map((e) => <button key={e.id} type="button" className={`big ${pick === e.id ? "on" : ""}`} aria-pressed={pick === e.id} disabled={!!e.busy} onClick={() => setPick(e.id)}>{e.code}{e.busy && <small style={{ display: "block", fontWeight: 400 }}>사용 중</small>}</button>)}</div></div>}
          <button className="big main" disabled={busy || left <= 0 || (eq.length > 0 && !pick)} onClick={() => act(`operations/${o.id}/start`, { equipment_id: pick || null }, `${o.process} 시작`, "작업을 시작했습니다")}>{left <= 0 ? "앞 공정을 기다리는 중" : eq.length > 0 && !pick ? "설비를 먼저 고르세요" : status === "paused" ? "다시 시작" : "작업 시작"}</button>
        </section>
      ) : (
        <div className="grid2">
          <section className="panel"><h2>{o.is_inspection ? "검사 결과" : "끝낸 수량"}</h2>
            {step("양품", good, setGood, left - bad)}{step("불량", bad, setBad, left - good)}
            {bad > 0 && <div className="f"><span>불량 사유</span><div className="tiles">{reasons.filter((r) => r.kind === "defect").map((r) => <button key={r.id} type="button" className={`big bad ${why === r.id ? "on" : ""}`} aria-pressed={why === r.id} onClick={() => setWhy(r.id)}>{r.name}</button>)}</div></div>}
            {specs.map((s) => { const v = m[s.id], x = Number(v), out = v && ((s.lower != null && x < s.lower) || (s.upper != null && x > s.upper)); return <div className="f" key={s.id}><label htmlFor={`s${s.id}`}>{s.name} ({s.unit})</label><input id={`s${s.id}`} inputMode="decimal" value={v ?? ""} onChange={(e) => setM({ ...m, [s.id]: e.target.value })} /><small className={out ? "warn" : ""}>기준 {n(s.lower)} ~ {n(s.upper)}{out && ". 기준을 벗어났습니다"}</small></div>; })}
            {specs.length > 0 && <p className="quiet">측정값이 제품마다 다르면 한 개씩 저장하세요.</p>}
            <button className="big main" disabled={busy || good + bad === 0 || (bad > 0 && !why) || specs.some((s) => !m[s.id])} onClick={result}>{good + bad ? `${good + bad}개 저장` : "수량을 넣으세요"}</button>
          </section>
          <section className="panel"><h2>일시정지</h2>
            {stop ? <><p>멈추는 이유를 누르세요.</p><div className="tiles">{reasons.filter((r) => r.kind === "pause").map((r) => <button key={r.id} type="button" className="big pause" disabled={busy} onClick={async () => { if (await act(`operations/${o.id}/pause`, { reason_id: r.id }, `${o.process} 정지`, `${r.name}(으)로 멈췄습니다`)) setStop(false); }}>{r.name}</button>)}</div><button type="button" className="btn" onClick={() => setStop(false)}>돌아가기</button></> : <button type="button" className="big pause" onClick={() => setStop(true)}>작업 멈추기</button>}
          </section>
        </div>
      )}
      {may && live && <section className="panel"><h2>자재 투입</h2>
        <div className="tw"><table><thead><tr><th>자재</th><th className="n">필요</th><th className="n">투입</th><th>현장에 있는 LOT</th></tr></thead><tbody>{mats.map((x) => <tr key={x.id}><td>{x.name}</td><td className="n">{n(x.need)} {x.unit}</td><td className={`n ${x.used > x.need ? "warn" : ""}`}>{n(x.used)}</td><td>{x.lots ?? <span className="warn">없음. 창고에 불출을 요청하세요</span>}</td></tr>)}</tbody></table></div>
        <form className="tiles" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", alignItems: "end" }} onSubmit={material}>
          <div className="f"><label htmlFor="lot">LOT 번호</label><input id="lot" name="lot" required autoComplete="off" placeholder="바코드를 읽으세요" onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); document.getElementById("mq")?.focus(); } }} /></div>
          <div className="f"><label htmlFor="mq">수량</label><input id="mq" name="qty" required type="number" min="0" step="0.001" inputMode="decimal" /></div>
          <button className="big" style={{ minHeight: 56 }} disabled={busy}>투입 저장</button>
        </form></section>}
    </>
  );
}
