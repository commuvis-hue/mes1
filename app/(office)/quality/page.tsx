import Link from "next/link";
import Act from "@/components/Act";
import { St, Table } from "@/components/Bits";
import { can, need, OFFICE } from "@/lib/auth";
import { rows } from "@/lib/db";
import { lotQuality, n, when } from "@/lib/labels";
import { lotList } from "@/lib/queries";
export const metadata = { title: "품질" };
export default async function Page() {
  const u = await need(...OFFICE);
  const [holds, nc, ops, hist] = await Promise.all([
    lotList("l.quality='hold'"),
    rows("select n.*,w.no wo_no,i.name item,o.process,o.seq,s.name reason,u.name who from nonconformities n join work_orders w on w.id=n.wo_id join items i on i.id=w.item_id join operations o on o.id=n.op_id left join reasons s on s.id=n.reason_id join production_results r on r.id=n.result_id join users u on u.id=r.worker_id where n.open_qty>0 order by n.id"),
    rows("select id,wo_id,seq,process from operations where wo_id in(select wo_id from nonconformities where open_qty>0) order by seq"),
    rows("select d.*,n.no,n.wo_id,w.no wo_no,o.process target,x.no new_no,u.name who from nc_decisions d join nonconformities n on n.id=d.nc_id join work_orders w on w.id=n.wo_id left join operations o on o.id=d.target_op_id left join work_orders x on x.id=d.new_wo_id left join users u on u.id=d.user_id order by d.id desc limit 50"),
  ]);
  return (
    <>
      <h1>품질</h1>
      <section><h2>처리할 불량</h2>
        <Table head={["번호", "작업지시", "공정", "사유", ["남은 수량"], "발생", ""]} count={nc.length} empty="처리할 불량이 없습니다">
          {nc.map((x) => <tr key={x.id}><td className="nw">{x.no}</td><td><Link href={`/work-orders/${x.wo_id}`}>{x.wo_no}</Link><br /><span className="quiet">{x.item}</span></td><td>{x.process}</td><td>{x.reason}</td><td className="n warn">{n(x.open_qty)}</td><td className="nw">{when(x.at)}<br /><span className="quiet">{x.who}</span></td>
            <td>{can(u, "quality", "planner") && <Act path={`nonconformities/${x.id}/decide`} label="처리" kind="sm main" title={`${x.no} 불량 처리`} submit="저장" fields={[
              { name: "kind", label: "처리 방법", type: "select", options: [{ value: "rework", label: "재작업 - 고쳐서 다시 진행" }, { value: "scrap", label: "폐기 - 버림" }] }, { name: "qty", label: "수량", type: "number", min: 1, max: x.open_qty, value: x.open_qty },
              { name: "target_op_id", label: "다시 시작할 공정", type: "select", when: ["kind", "rework"], options: ops.filter((o) => o.wo_id === x.wo_id && o.seq <= x.seq).map((o) => ({ value: o.id, label: o.process })) },
              { name: "replace", label: "보충 생산", type: "select", when: ["kind", "scrap"], options: [{ value: "yes", label: "폐기한 만큼 작업지시를 새로 만듦" }, { value: "no", label: "만들지 않음" }] }, { name: "memo", label: "판단 근거", type: "textarea", required: false }]} />}</td></tr>)}
        </Table></section>
      <section><h2>검사를 기다리는 LOT</h2>
        <Table head={["LOT", "품목", "공급처·지시", "제조 번호", "받은 시각", ""]} count={holds.length} empty="기다리는 LOT가 없습니다">
          {holds.map((l) => <tr key={l.id}><td className="nw"><Link href={`/stock/${l.id}`}>{l.no}</Link></td><td>{l.item}</td><td>{l.partner ?? l.wo_no ?? "-"}</td><td>{l.heat_no ?? "-"}</td><td className="nw">{when(l.created_at)}</td><td>{can(u, "quality") && <Act path={`lots/${l.id}/inspect`} label="검사 판정" kind="sm main" title={`${l.no} 검사`} submit="저장" fields={[{ name: "verdict", label: "판정", type: "select", options: [{ value: "pass", label: "합격" }, { value: "fail", label: "불합격" }] }, { name: "memo", label: "내용", type: "textarea", required: false, hint: "불합격이면 사유를 꼭 적으세요" }]} />}</td></tr>)}
        </Table></section>
      <section><h2>처리한 불량</h2>
        <Table head={["시각", "번호", "작업지시", "처리", ["수량"], "내용", "담당"]} count={hist.length} empty="처리한 기록이 없습니다">
          {hist.map((d) => <tr key={d.id}><td className="nw">{when(d.at)}</td><td className="nw">{d.no}</td><td className="nw"><Link href={`/work-orders/${d.wo_id}`}>{d.wo_no}</Link></td><td><St s={d.kind === "scrap" ? "fail" : "hold"} names={{ ...lotQuality, fail: "폐기", hold: "재작업" }} /></td><td className="n">{d.qty}</td><td>{d.target && `${d.target}부터 다시`}{d.new_no && <Link href={`/work-orders/${d.new_wo_id}`}>{d.new_no} 보충</Link>} <span className="quiet">{d.memo}</span></td><td>{d.who}</td></tr>)}
        </Table></section>
    </>
  );
}
