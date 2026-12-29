import { notFound } from "next/navigation";
import { PrintButton } from "@/components/Live";
import { need, OFFICE } from "@/lib/auth";
import { rows } from "@/lib/db";
import { n } from "@/lib/labels";
export const dynamic = "force-dynamic";
export const metadata = { title: "거래명세서" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await need(...OFFICE);
  const id = Number((await params).id);
  const r = Number.isInteger(id) && id < 2e9 ? await rows("select h.*,o.no order_no,p.name partner,i.code,i.name item,i.spec,i.unit,s.qty,l.no lot from shipments h join sales_orders o on o.id=h.order_id join partners p on p.id=o.partner_id join shipment_lines s on s.shipment_id=h.id join lots l on l.id=s.lot_id join items i on i.id=l.item_id where h.id=$1", [id]) : [];
  if (!r.length) notFound();
  const h = r[0];
  return (
    <main className="paper"><div className="acts noprint"><PrintButton /></div>
      <h1>거래명세서</h1><dl className="facts"><div><dt>받는 곳</dt><dd>{h.partner} 귀중</dd></div><div><dt>출하번호</dt><dd>{h.no}</dd></div><div><dt>출하일</dt><dd>{h.ship_date}</dd></div><div><dt>수주번호</dt><dd>{h.order_no}</dd></div></dl>
      <table><thead><tr><th>품번</th><th>품명</th><th>규격</th><th>LOT</th><th className="n">수량</th></tr></thead><tbody>{r.map((x, i) => <tr key={i}><td>{x.code}</td><td>{x.item}</td><td>{x.spec}</td><td>{x.lot}</td><td className="n">{n(x.qty)} {x.unit}</td></tr>)}</tbody></table>
      {h.memo && <p>{h.memo}</p>}<p style={{ marginTop: "14mm" }}>보내는 사람 (서명)　　　　　　　　　　받는 사람 (서명)</p></main>
  );
}
