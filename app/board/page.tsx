import { Rail } from "@/components/Bits";
import { Clock, Live } from "@/components/Live";
import { need, OFFICE } from "@/lib/auth";
import { one, TODAY } from "@/lib/db";
import { eqState, n, today } from "@/lib/labels";
import { equipmentNow, workOrders } from "@/lib/queries";
export const dynamic = "force-dynamic";
export const metadata = { title: "현황판" };
export default async function Page() {
  await need(...OFFICE);
  const [ws, eq, k] = await Promise.all([workOrders("w.status in('released','running','paused')", [], undefined, 10), equipmentNow(), one(`select
    (select count(*) from work_orders where status in('released','running','paused')) active, (select count(*) from operations where status='running') run,
    (select count(*) from work_orders where due_date<${TODAY} and status not in('done','closed','cancelled')) late,
    (select coalesce(sum(r.good),0) from production_results r join operations o on o.id=r.op_id where (r.at at time zone 'Asia/Seoul')::date=${TODAY} and not exists(select 1 from operations x where x.wo_id=o.wo_id and x.seq>o.seq)) made,
    (select coalesce(sum(defect),0) from production_results where (at at time zone 'Asia/Seoul')::date=${TODAY}) bad`)]);
  const seen = eq.filter((e) => e.state);
  return (
    <main className="board">
      <Live every={5} />
      <header><h1>생산 현황</h1><Clock /></header>
      <dl className="sum"><div><dt>진행할 작업지시</dt><dd>{n(k!.active)}</dd></div><div><dt>지금 작업 중인 공정</dt><dd>{n(k!.run)}</dd></div><div><dt>오늘 완성</dt><dd>{n(k!.made)}</dd></div><div className={k!.bad ? "warn" : ""}><dt>오늘 불량</dt><dd>{n(k!.bad)}</dd></div><div className={k!.late ? "warn" : ""}><dt>납기 지난 작업</dt><dd>{n(k!.late)}</dd></div></dl>
      <section>{ws.map((w) => <div className="bjob" key={w.id}><div><strong>{w.item}</strong>{w.partner ?? "재고용"} {w.no}</div><Rail ops={w.ops} big /><div className={`due ${w.late ? "late" : ""}`}>{w.due_date ? (w.due_date === today() ? "오늘 납기" : w.late ? "납기 지남" : `${Number(w.due_date.slice(5, 7))}월 ${Number(w.due_date.slice(8))}일`) : ""}</div></div>)}{!ws.length && <p>진행할 작업지시가 없습니다.</p>}</section>
      {seen.length > 0 && <ul className="eqs">{seen.map((e) => <li key={e.id} className={e.state}><b>{e.code}</b>{eqState[e.state]}</li>)}</ul>}
    </main>
  );
}
