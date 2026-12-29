import Link from "next/link";
import Act from "@/components/Act";
import { St, Table } from "@/components/Bits";
import { can, need, OFFICE } from "@/lib/auth";
import { n, orderStatus, today } from "@/lib/labels";
import { opts, orderLines, orderState } from "@/lib/queries";
export const metadata = { title: "수주" };
export default async function Page() {
  const u = await need(...OFFICE);
  const [ls, partners, items] = await Promise.all([orderLines("o.id in(select id from sales_orders order by id desc limit 200)"), opts("select id value,name label from partners where kind='customer' and active order by name"), opts("select id value,code||' '||name label from items where kind='product' and active order by code")]);
  const g = Object.values(ls.reduce<Record<string, any[]>>((m, l) => ((m[`o${l.order_id}`] ??= []).push(l), m), {})).sort((a, b) => b[0].order_id - a[0].order_id);
  return (
    <>
      <div className="head"><h1>수주</h1><div className="acts">{can(u, "sales") && <Act path="orders" label="수주 등록" kind="main" wide fields={[
        { name: "partner_id", label: "거래처", type: "select", options: partners }, { name: "order_date", label: "수주일", type: "date", value: today() },
        { name: "lines", label: "품목", type: "rows", columns: [{ name: "item_id", label: "제품", type: "select", options: items, wide: true, placeholder: "제품 선택" }, { name: "qty", label: "수량", type: "number", min: 1 }, { name: "due_date", label: "납기", type: "date" }] },
        { name: "memo", label: "메모", required: false }]} />}</div></div>
      <Table head={["수주번호", "거래처", "제품", "납기", ["주문"], ["지시"], ["완성"], ["출하"], "상태"]} count={g.length} empty="등록한 수주가 없습니다">
        {g.map((o) => o.map((l, k) => <tr key={l.id}><td className="nw">{k === 0 && <Link href={`/orders/${l.order_id}`}>{l.no}</Link>}</td><td>{k === 0 && l.partner}</td><td>{l.item}</td><td className={`nw ${l.due_date < today() && l.shipped < l.qty && !l.cancelled_at ? "warn" : ""}`}>{l.due_date}</td><td className="n">{n(l.qty)}</td><td className="n">{n(l.planned)}</td><td className="n">{n(l.made)}</td><td className="n">{n(l.shipped)}</td><td>{k === 0 && <St s={orderState(o)} names={orderStatus} />}</td></tr>))}
      </Table>
      <p className="quiet">최근 수주 200건을 보여 줍니다.</p>
    </>
  );
}
