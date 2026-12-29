import Link from "next/link";
import Act from "@/components/Act";
import { Table } from "@/components/Bits";
import { can, need, OFFICE } from "@/lib/auth";
import { rows } from "@/lib/db";
import { n, today } from "@/lib/labels";
import { orderLines } from "@/lib/queries";
export const metadata = { title: "출하" };
export default async function Page() {
  const u = await need(...OFFICE);
  const [ls, lots, done] = await Promise.all([
    orderLines("o.cancelled_at is null and coalesce((select sum(qty) from shipment_lines s where s.line_id=l.id),0)<l.qty"),
    rows("select l.id,l.no,l.item_id,w.line_id,sum(t.qty) q from lots l join inventory_tx t on t.lot_id=l.id join locations c on c.id=t.location_id and c.code='FG' left join work_orders w on w.id=l.wo_id where l.quality='pass' group by l.id,w.line_id having sum(t.qty)>0 order by l.id"),
    rows("select h.*,o.no order_no,p.name partner,i.name item,s.qty,t.no lot,t.id lot_id from shipments h join sales_orders o on o.id=h.order_id join partners p on p.id=o.partner_id join shipment_lines s on s.shipment_id=h.id join lots t on t.id=s.lot_id join items i on i.id=t.item_id order by h.id desc limit 100"),
  ]);
  return (
    <>
      <h1>출하</h1>
      <section><h2>출하할 주문</h2>
        <Table head={["납기", "거래처", "제품", ["남은 수량"], "출하할 수 있는 LOT", ""]} count={ls.length} empty="출하할 주문이 없습니다">
          {ls.map((l) => { const ok = lots.filter((x) => x.line_id === l.id || (!x.line_id && x.item_id === l.item_id)), left = l.qty - l.shipped; return (
            <tr key={l.id}><td className={`nw ${l.due_date < today() ? "warn" : ""}`}>{l.due_date}</td><td>{l.partner}<br /><Link href={`/orders/${l.order_id}`}>{l.no}</Link></td><td>{l.item}</td><td className="n">{n(left)}</td><td>{ok.length ? ok.map((x) => `${x.no} (${n(x.q)}개)`).join(", ") : <span className="quiet">아직 없음</span>}</td>
              <td>{ok.length > 0 && can(u, "store") && <Act path="shipments" label="출하" kind="sm main" title={`${l.partner} ${l.item} 출하`} extra={{ line_id: l.id }} fields={[{ name: "lot_id", label: "LOT", type: "select", value: ok[0].id, options: ok.map((x) => ({ value: x.id, label: `${x.no} (${n(x.q)}개)` })) }, { name: "qty", label: "수량", type: "number", min: 1, max: left, value: Math.min(left, ok[0].q) }, { name: "memo", label: "메모", required: false }]} done="출하했습니다" />}</td></tr>); })}
        </Table></section>
      <section><h2>출하 기록</h2>
        <Table head={["출하번호", "출하일", "거래처", "제품", "LOT", ["수량"], ""]} count={done.length} empty="출하한 기록이 없습니다">
          {done.map((s) => <tr key={s.id}><td className="nw">{s.no}</td><td className="nw">{s.ship_date}</td><td>{s.partner}<br /><Link href={`/orders/${s.order_id}`}>{s.order_no}</Link></td><td>{s.item}</td><td className="nw"><Link href={`/stock/${s.lot_id}`}>{s.lot}</Link></td><td className="n">{n(s.qty)}</td><td><Link href={`/print/ship/${s.id}`} target="_blank">거래명세서</Link></td></tr>)}
        </Table></section>
    </>
  );
}
