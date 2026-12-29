import Link from "next/link";
import { notFound } from "next/navigation";
import Act from "@/components/Act";
import { Rail, St, Table } from "@/components/Bits";
import { can, need, OFFICE } from "@/lib/auth";
import { rows } from "@/lib/db";
import { mins, n, opStatus, when, woStatus } from "@/lib/labels";
import { opts, workOrders } from "@/lib/queries";
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const u = await need(...OFFICE), id = Number((await params).id);
  if (!Number.isInteger(id) || id > 2e9) notFound();
  const w = (await workOrders("w.id=$1", [id]))[0];
  if (!w) notFound();
  const [bom, res, used, ncs, eq, workers, lot, pauses] = await Promise.all([
    rows(`select i.id,i.code,i.name,i.unit,b.qty*$2::int need,coalesce((select sum(m.qty) from material_consumption m join lots l on l.id=m.lot_id where m.wo_id=$1 and l.item_id=i.id),0) used,
      coalesce((select sum(t.qty) from inventory_tx t join lots l on l.id=t.lot_id join locations c on c.id=t.location_id where l.item_id=i.id and l.quality='pass' and c.is_floor),0) floor
      from bom_lines b join items i on i.id=b.material_id where b.bom_id=$3 order by i.code`, [id, w.qty, w.bom_id]),
    rows(`select r.*,o.process,u.name worker,e.code eq,s.name reason,exists(select 1 from production_results x where x.reverse_of=r.id) reversed from production_results r join operations o on o.id=r.op_id join users u on u.id=r.worker_id left join equipment e on e.id=r.equipment_id left join reasons s on s.id=r.defect_reason_id where o.wo_id=$1 order by r.id desc`, [id]),
    rows(`select m.*,l.no lot,i.name item,i.unit,u.name worker,o.process,exists(select 1 from material_consumption x where x.reverse_of=m.id) reversed from material_consumption m join lots l on l.id=m.lot_id join items i on i.id=l.item_id join operations o on o.id=m.op_id left join users u on u.id=m.user_id where m.wo_id=$1 order by m.id desc`, [id]),
    rows("select * from nonconformities where wo_id=$1 and open_qty>0", [id]),
    rows("select id,code,name,process from equipment where active order by code"),
    opts("select id value,name label from users where active and role in('worker','leader','quality') order by name"),
    rows("select id,no from lots where wo_id=$1", [id]),
    rows("select e.at,s.name,o.process,u.name worker from operation_events e join operations o on o.id=e.op_id join reasons s on s.id=e.reason_id left join users u on u.id=e.user_id where o.wo_id=$1 and e.kind='pause' order by e.id desc limit 20", [id]),
  ]);
  const on = ["released", "running", "paused"].includes(w.status), plan = can(u, "planner"), lead = can(u, "planner", "leader");
  return (
    <>
      <div className="head"><div><h1>{w.no} <St s={w.status} names={woStatus} /></h1><p>{w.item} {n(w.qty)}개 · {w.order_id ? <Link href={`/orders/${w.order_id}`}>{w.partner} {w.order_no}</Link> : "재고용"}{w.parent_id && <> · <Link href={`/work-orders/${w.parent_id}`}>{w.parent_no}</Link> 폐기분 보충</>}</p></div>
        <div className="acts">
          {plan && w.status === "planned" && <Act path={`work-orders/${id}/confirm`} label="확정" kind="main" note="수량과 납기를 확정합니다. 현장에는 배포한 뒤에 보입니다." done="확정했습니다" />}
          {lead && w.status === "confirmed" && <Act path={`work-orders/${id}/release`} label="현장에 배포" kind="main" note="지금의 도면 개정을 고정하고 현장 화면에 보여 줍니다." done="배포했습니다" />}
          {plan && w.status === "done" && <Act path={`work-orders/${id}/close`} label="마감" kind="main" note="마감하면 실적과 자재 투입을 더 이상 정정할 수 없습니다." done="마감했습니다" />}
          {plan && !["done", "closed", "cancelled"].includes(w.status) && <Act path={`work-orders/${id}/update`} label="변경" title="작업지시 변경" submit="저장" extra={{ version: w.version }} fields={[{ name: "qty", label: "수량", type: "number", value: w.qty, min: 1 }, { name: "priority", label: "우선순위", type: "number", min: 1, max: 9, value: w.priority, hint: "1이 가장 급함" }, { name: "plan_start", label: "시작 예정일", type: "date", value: w.plan_start, required: false }, { name: "due_date", label: "완료 예정일", type: "date", value: w.due_date, required: false }, { name: "reason", label: "변경 사유", required: false }]} />}
          {!["planned", "cancelled"].includes(w.status) && <Link className="btn" href={`/print/wo/${id}`} target="_blank">QR 지시서 인쇄</Link>}
          {plan && ["planned", "confirmed", "released"].includes(w.status) && <Act path={`work-orders/${id}/cancel`} label="취소" kind="bad" title="작업지시 취소" submit="작업지시 취소" fields={[{ name: "reason", label: "취소 사유" }]} />}
        </div></div>
      {on && (w.now_rev ?? "") !== (w.drawing_rev ?? "") && <div className="note bad"><p><strong>도면이 {w.now_rev} 개정으로 바뀌었습니다.</strong> 이 지시는 {w.drawing_rev ?? "번호 없음"} 개정으로 배포했습니다. 확인하기 전에는 실적을 입력할 수 없습니다.</p>{can(u, "planner", "leader", "quality") && <div className="acts" style={{ marginTop: 8 }}><Act path={`work-orders/${id}/ack-drawing`} label="새 도면 확인" extra={{ rev: w.now_rev ?? "" }} note={`${w.now_rev} 개정 도면을 확인했고, 이미 만든 수량에 문제가 없는지 점검했습니다.`} /></div>}</div>}
      {ncs.length > 0 && <p className="note">처리하지 않은 불량이 {ncs.reduce((s, x) => s + x.open_qty, 0)}개 있습니다. <Link href="/quality">품질 화면</Link>에서 재작업이나 폐기를 정하세요.</p>}
      <Rail ops={w.ops} big />
      <dl className="facts"><div><dt>도면</dt><dd>{w.drawing_no ?? "-"} {w.drawing_rev && `(${w.drawing_rev} 개정)`}</dd></div><div><dt>시작 예정</dt><dd>{w.plan_start ?? "-"}</dd></div><div><dt>완료 예정</dt><dd className={w.late ? "warn" : ""}>{w.due_date ?? "-"}</dd></div><div><dt>우선순위</dt><dd>{w.priority}</dd></div><div><dt>완제품 LOT</dt><dd>{lot[0] ? <Link href={`/stock/${lot[0].id}`}>{lot[0].no}</Link> : "-"}</dd></div></dl>
      <section><h2>공정</h2><Table head={["공정", ["받은 수량"], ["양품"], ["불량"], ["남음"], "설비", "작업자", "상태", ""]} count={w.ops.length}>
        {w.ops.map((o: any) => <tr key={o.id}><td><strong>{o.process}</strong> <span className="quiet">기준 {n(o.std_minutes)}분</span></td><td className="n">{n(o.input)}</td><td className="n">{n(o.good)}</td><td className={`n ${o.defect ? "warn" : ""}`}>{n(o.defect)}</td><td className="n">{n(o.avail)}</td><td>{o.eq ?? "-"}</td><td>{o.worker ?? "미정"}</td><td><St s={o.status} names={opStatus} /></td>
          <td>{lead && !["done", "closed", "cancelled"].includes(w.status) && !["running", "done"].includes(o.status) && <Act path={`operations/${o.id}/assign`} label="배정" kind="sm" title={`${o.process} 배정`} submit="저장" fields={[{ name: "equipment_id", label: "설비", type: "select", value: o.equipment_id, required: false, placeholder: "정하지 않음", options: eq.filter((e) => e.process === o.process).map((e) => ({ value: e.id, label: `${e.code} ${e.name}` })) }, { name: "worker_id", label: "작업자", type: "select", value: o.worker_id, required: false, placeholder: "정하지 않음", options: workers }]} />}</td></tr>)}
      </Table></section>
      <section><h2>자재</h2><Table head={["자재", ["필요량"], ["투입량"], ["현장 재고"]]} count={bom.length}>{bom.map((m) => <tr key={m.id}><td>{m.name} <span className="quiet">{m.code}</span></td><td className="n">{n(m.need)} {m.unit}</td><td className="n">{n(m.used)}</td><td className="n">{n(m.floor)}</td></tr>)}</Table></section>
      <section><h2>실적</h2><Table head={["시각", "공정", "작업자", "설비", ["양품"], ["불량"], "사유", ["작업 시간"], ""]} count={res.length} empty="아직 실적이 없습니다">
        {res.map((r) => <tr key={r.id}><td className="nw">{when(r.at)}</td><td>{r.process}</td><td>{r.worker}</td><td>{r.eq ?? "-"}</td><td className="n">{n(r.good)}</td><td className="n">{n(r.defect)}</td><td>{r.reverse_of ? `정정: ${r.memo}` : (r.reason ?? "")}</td><td className="n">{mins(Math.abs(r.work_seconds))}</td><td>{r.reversed ? <span className="quiet">정정됨</span> : !r.reverse_of && lead && w.status !== "closed" && <Act path={`results/${r.id}/reverse`} label="정정" kind="sm" title="실적 정정" submit="이 실적 취소" note="이 실적과 같은 수량을 빼는 기록을 남깁니다. 맞는 수량은 현장 화면에서 다시 입력하세요." fields={[{ name: "reason", label: "정정 사유" }]} />}</td></tr>)}
      </Table></section>
      <div className="two">
        <section><h2>투입한 자재 LOT</h2><Table head={["시각", "LOT", ["수량"], ""]} count={used.length} empty="아직 투입한 자재가 없습니다">{used.map((m) => <tr key={m.id}><td className="nw">{when(m.at)}</td><td><Link href={`/stock/${m.lot_id}`}>{m.lot}</Link><br /><span className="quiet">{m.item}, {m.process}</span></td><td className="n">{n(m.qty)} {m.unit}</td><td>{m.reversed ? <span className="quiet">정정됨</span> : !m.reverse_of && can(u, "leader", "store") && w.status !== "closed" && <Act path={`consumptions/${m.id}/reverse`} label="정정" kind="sm" title="투입 정정" submit="투입 취소" fields={[{ name: "reason", label: "정정 사유" }]} />}</td></tr>)}</Table></section>
        <section><h2>정지 기록</h2><Table head={["시각", "공정", "사유", "작업자"]} count={pauses.length} empty="정지한 기록이 없습니다">{pauses.map((p, i) => <tr key={i}><td className="nw">{when(p.at)}</td><td>{p.process}</td><td>{p.name}</td><td>{p.worker}</td></tr>)}</Table></section>
      </div>
    </>
  );
}
