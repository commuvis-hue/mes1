import Link from "next/link";
import { notFound } from "next/navigation";
import Act from "@/components/Act";
import { Rail, St, Table } from "@/components/Bits";
import { can, need, OFFICE } from "@/lib/auth";
import { rows } from "@/lib/db";
import { n, orderStatus, today, woStatus } from "@/lib/labels";
import { opts, orderLines, orderState, workOrders } from "@/lib/queries";
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const u = await need(...OFFICE), id = Number((await params).id);
  if (!Number.isInteger(id) || id > 2e9) notFound();
  const ls = await orderLines("o.id=$1", [id]);
  if (!ls.length) notFound();
  const [wos, ships, need_, items] = await Promise.all([
    workOrders("o.id=$1", [id], "w.id"),
    rows("select h.*,s.qty,i.name item,t.no lot,t.id lot_id from shipments h join shipment_lines s on s.shipment_id=h.id join lots t on t.id=s.lot_id join items i on i.id=t.item_id where h.order_id=$1 order by h.id", [id]),
    // 아직 지시하지 않은 수량에 필요한 자재와 지금 쓸 수 있는 재고
    rows(`with n as (select b.material_id,sum(b.qty*greatest(l.qty-coalesce((select sum(qty) from work_orders w where w.line_id=l.id and parent_id is null and status<>'cancelled'),0),0)) need from sales_order_lines l join bom_versions v on v.item_id=l.item_id and v.active join bom_lines b on b.bom_id=v.id where l.order_id=$1 group by 1)
      select i.code,i.name,i.unit,n.need,coalesce((select sum(t.qty) from inventory_tx t join lots x on x.id=t.lot_id where x.item_id=i.id and x.quality='pass'),0) have from n join items i on i.id=n.material_id where n.need>0 order by i.code`, [id]),
    opts("select id value,code||' '||name label from items where kind='product' and active order by code"),
  ]);
  const o = ls[0], st = orderState(ls), live = st !== "cancelled";
  return (
    <>
      <div className="head"><div><h1>{o.no} <St s={st} names={orderStatus} /></h1><p>{o.partner} · 수주일 {o.order_date}{o.memo && ` · ${o.memo}`}</p></div>
        <div className="acts">{can(u, "sales") && live && <><Act path={`orders/${id}/lines`} label="품목 추가" fields={[{ name: "item_id", label: "제품", type: "select", options: items }, { name: "qty", label: "수량", type: "number", min: 1 }, { name: "due_date", label: "납기", type: "date" }]} />{st === "open" && <Act path={`orders/${id}/cancel`} label="수주 취소" kind="bad" fields={[{ name: "reason", label: "취소 사유" }]} />}</>}</div></div>
      <section><h2>주문 품목</h2>
        <Table head={["제품", "납기", ["주문"], ["지시"], ["완성"], ["출하"], ""]} count={ls.length}>
          {ls.map((l) => <tr key={l.id}><td>{l.item}<br /><span className="quiet">{l.code}</span></td><td className="nw">{l.due_date}</td><td className="n">{n(l.qty)}</td><td className="n">{n(l.planned)}</td><td className="n">{n(l.made)}</td><td className="n">{n(l.shipped)}</td>
            <td><div className="acts">{live && can(u, "planner") && l.qty > l.planned && <Act path="work-orders" label="작업지시 만들기" kind="sm main" title={`${l.item} 작업지시`} submit="만들기" extra={{ line_id: l.id }} fields={[{ name: "qty", label: "지시 수량", type: "number", min: 1, max: l.qty - l.planned, value: l.qty - l.planned, hint: `더 지시할 수 있는 수량 ${l.qty - l.planned}개` }, { name: "plan_start", label: "시작 예정일", type: "date", value: today() }, { name: "due_date", label: "완료 예정일", type: "date", value: l.due_date }, { name: "priority", label: "우선순위", type: "number", min: 1, max: 9, value: 5, hint: "1이 가장 급함" }]} />}
              {live && can(u, "sales") && <Act path={`order-lines/${l.id}/update`} label="변경" kind="sm" title="수량·납기 변경" submit="저장" fields={[{ name: "qty", label: "수량", type: "number", value: l.qty, min: 1 }, { name: "due_date", label: "납기", type: "date", value: l.due_date }, { name: "reason", label: "변경 사유", required: false }]} />}</div></td></tr>)}
        </Table></section>
      {live && need_.length > 0 && <section><h2>남은 지시에 필요한 자재</h2>
        <Table head={["자재", ["필요량"], ["합격 재고"], ["부족"]]} count={need_.length}>{need_.map((m) => <tr key={m.code}><td>{m.name} <span className="quiet">{m.code}</span></td><td className="n">{n(m.need)} {m.unit}</td><td className="n">{n(m.have)}</td><td className={`n ${m.need > m.have ? "warn" : ""}`}>{m.need > m.have ? n(m.need - m.have) : "없음"}</td></tr>)}</Table>
        <p className="quiet">재고는 다른 주문에 쓸 예정인 양을 빼지 않은 값입니다.</p></section>}
      <section><h2>작업지시</h2><Table head={["지시번호", "공정별 양품", "상태"]} count={wos.length} empty="아직 작업지시가 없습니다">{wos.map((w) => <tr key={w.id}><td className="nw"><Link href={`/work-orders/${w.id}`}>{w.no}</Link>{w.parent_no && <><br /><span className="quiet">{w.parent_no} 보충</span></>}</td><td><Rail ops={w.ops} /></td><td><St s={w.status} names={woStatus} /></td></tr>)}</Table></section>
      <section><h2>출하</h2><Table head={["출하번호", "출하일", "제품", "LOT", ["수량"], ""]} count={ships.length} empty="아직 출하하지 않았습니다">{ships.map((s) => <tr key={s.id}><td className="nw">{s.no}</td><td className="nw">{s.ship_date}</td><td>{s.item}</td><td className="nw"><Link href={`/stock/${s.lot_id}`}>{s.lot}</Link></td><td className="n">{n(s.qty)}</td><td><Link href={`/print/ship/${s.id}`} target="_blank">거래명세서</Link></td></tr>)}</Table></section>
    </>
  );
}
