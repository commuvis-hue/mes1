import Link from "next/link";
import { St, Table } from "@/components/Bits";
import { need, OFFICE } from "@/lib/auth";
import { rows } from "@/lib/db";
import { lotQuality, n, when } from "@/lib/labels";
export const metadata = { title: "이력 추적" };
export default async function Page({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  await need(...OFFICE);
  const q = ((await searchParams).q ?? "").trim().slice(0, 60);
  // 입력한 번호(LOT, 제조 번호, 작업지시, 출하, 수주)에 걸리는 작업지시를 모두 찾음
  const lots = q ? await rows("select l.*,i.name item,i.unit,p.name partner from lots l join items i on i.id=l.item_id left join partners p on p.id=l.partner_id where upper(l.no)=upper($1) or upper(l.heat_no)=upper($1) or l.id in(select s.lot_id from shipment_lines s join shipments h on h.id=s.shipment_id where upper(h.no)=upper($1)) limit 50", [q]) : [];
  const wos = q ? await rows(`select w.id,w.no,w.qty,w.drawing_rev,i.name item,o.no order_no,o.id order_id,p.name partner,l.id lot_id,l.no lot,l.quality from work_orders w join items i on i.id=w.item_id left join lots l on l.wo_id=w.id left join sales_order_lines sl on sl.id=w.line_id left join sales_orders o on o.id=sl.order_id left join partners p on p.id=o.partner_id
    where w.status<>'cancelled' and (upper(w.no)=upper($1) or upper(o.no)=upper($1) or l.id=any($2::int[]) or w.id in(select wo_id from material_consumption where lot_id=any($2::int[]) group by wo_id having sum(qty)>0)) order by w.id limit 200`, [q, lots.map((l) => l.id)]) : [];
  const ids = wos.map((w) => w.id);
  const [mats, ships, work] = ids.length ? await Promise.all([
    rows("select m.wo_id,l.id lot_id,l.no,l.heat_no,l.cert_url,i.name item,i.unit,p.name partner,sum(m.qty) qty from material_consumption m join lots l on l.id=m.lot_id join items i on i.id=l.item_id left join partners p on p.id=l.partner_id where m.wo_id=any($1::int[]) group by 1,2,3,4,5,6,7,8 having sum(m.qty)<>0 order by 1,6", [ids]),
    rows("select w.id wo_id,h.id,h.no,h.ship_date,p.name partner,s.qty,l.no lot from shipment_lines s join shipments h on h.id=s.shipment_id join lots l on l.id=s.lot_id join work_orders w on w.id=l.wo_id join sales_orders o on o.id=h.order_id join partners p on p.id=o.partner_id where w.id=any($1::int[]) order by h.id", [ids]),
    rows("select o.wo_id,o.seq,o.process,u.name worker,e.code eq,sum(r.good) good,sum(r.defect) defect,max(r.at) at from production_results r join operations o on o.id=r.op_id join users u on u.id=(select worker_id from production_results z where z.id=coalesce(r.reverse_of,r.id)) left join equipment e on e.id=r.equipment_id where o.wo_id=any($1::int[]) group by 1,2,3,4,5 having sum(r.good)<>0 or sum(r.defect)<>0 order by 1,2", [ids]),
  ]) : [[], [], []];
  const found = lots.filter((l) => !l.wo_id);
  return (
    <>
      <h1>이력 추적</h1>
      <form className="filter"><input name="q" defaultValue={q} autoFocus aria-label="찾을 번호" placeholder="LOT, 제조 번호, 지시, 수주, 출하 번호" size={34} /><button className="btn main">추적</button></form>
      {!q ? <p className="quiet">번호를 입력하거나 바코드를 읽으세요. 자재 번호를 넣으면 그 자재가 들어간 제품과 납품처가, 제품 번호를 넣으면 사용한 자재와 작업자가 나옵니다.</p> : !lots.length && !wos.length ? <p className="note">{q}에 해당하는 이력이 없습니다. 번호를 끝까지 입력했는지 확인하세요.</p> : (
        <>
          {found.length > 0 && <section><h2>찾은 자재</h2><Table head={["LOT", "자재", "제조 번호", "공급처", "품질"]} count={found.length}>{found.map((l) => <tr key={l.id}><td><Link href={`/stock/${l.id}`}>{l.no}</Link></td><td>{l.item}</td><td>{l.heat_no ?? "-"}</td><td>{l.partner ?? "-"}</td><td><St s={l.quality} names={lotQuality} /></td></tr>)}</Table></section>}
          <section><h2>출하한 곳</h2><Table head={["거래처", "출하번호", "출하일", "제품 LOT", ["수량"]]} count={ships.length} empty="아직 출하한 제품이 없습니다">{ships.map((s, i) => <tr key={i}><td>{s.partner}</td><td>{s.no}</td><td>{s.ship_date}</td><td>{s.lot}</td><td className="n">{n(s.qty)}</td></tr>)}</Table></section>
          {wos.map((w) => <section key={w.id}><div className="sec-h"><h2><Link href={`/work-orders/${w.id}`}>{w.no}</Link> {w.item} {w.qty}개</h2><span>{w.partner ? <Link href={`/orders/${w.order_id}`}>{w.partner} {w.order_no}</Link> : "재고용"}{w.lot && <>, 제품 LOT <Link href={`/stock/${w.lot_id}`}>{w.lot}</Link></>}{w.drawing_rev && `, 도면 ${w.drawing_rev} 개정`}</span></div>
            <div className="two">
              <Table head={["투입한 자재", "제조 번호", ["수량"], "성적서"]} count={mats.filter((m) => m.wo_id === w.id).length} empty="투입한 자재 기록이 없습니다">{mats.filter((m) => m.wo_id === w.id).map((m) => <tr key={m.lot_id}><td>{m.item}<br /><Link href={`/trace?q=${m.no}`}>{m.no}</Link></td><td>{m.heat_no ?? "-"}<br /><span className="quiet">{m.partner}</span></td><td className="n">{n(m.qty)} {m.unit}</td><td>{m.cert_url ? <a href={m.cert_url} target="_blank" rel="noreferrer">열기</a> : "-"}</td></tr>)}</Table>
              <Table head={["공정", "작업자", "설비", ["양품"], ["불량"], "마지막 입력"]} count={work.filter((m) => m.wo_id === w.id).length} empty="작업 실적이 없습니다">{work.filter((m) => m.wo_id === w.id).map((m, i) => <tr key={i}><td>{m.process}</td><td>{m.worker}</td><td>{m.eq ?? "-"}</td><td className="n">{n(m.good)}</td><td className="n">{n(m.defect)}</td><td className="nw">{when(m.at)}</td></tr>)}</Table>
            </div></section>)}
        </>
      )}
    </>
  );
}
