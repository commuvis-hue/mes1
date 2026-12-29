import Link from "next/link";
import Act from "@/components/Act";
import { Rail, St, Table } from "@/components/Bits";
import { Live } from "@/components/Live";
import { need, OFFICE } from "@/lib/auth";
import { one, rows, TODAY } from "@/lib/db";
import { n, woStatus } from "@/lib/labels";
import { orderLines, workOrders } from "@/lib/queries";

export default async function Home({ searchParams }: { searchParams: Promise<{ denied?: string }> }) {
  const u = await need(...OFFICE), { denied } = await searchParams;
  const [k, live, lines, low, defects, rate] = await Promise.all([
    one(`select (select count(*) from work_orders where status in('released','running','paused')) active,
      (select count(*) from work_orders where due_date<${TODAY} and status not in('done','closed','cancelled')) late,
      (select coalesce(sum(r.good),0) from production_results r join operations o on o.id=r.op_id where (r.at at time zone 'Asia/Seoul')::date=${TODAY} and not exists(select 1 from operations x where x.wo_id=o.wo_id and x.seq>o.seq)) made,
      (select coalesce(sum(defect),0) from production_results where (at at time zone 'Asia/Seoul')::date=${TODAY}) bad,
      (select coalesce(sum(open_qty),0) from nonconformities where not voided) nc,
      (select count(*) from items) items`),
    workOrders("w.status in('released','running','paused')", [], undefined, 12),
    orderLines("o.cancelled_at is null and coalesce((select sum(qty) from shipment_lines s where s.line_id=l.id),0)<l.qty and l.due_date<=" + TODAY + "+7"),
    rows(`select i.id,i.code,i.name,i.unit,i.safety_stock,coalesce(sum(t.qty) filter(where l.quality='pass'),0) q from items i left join lots l on l.item_id=i.id left join inventory_tx t on t.lot_id=l.id where i.kind='material' and i.active group by i.id having coalesce(sum(t.qty) filter(where l.quality='pass'),0)<i.safety_stock order by i.code`),
    rows(`select s.name,sum(d.defect)::int q from production_results d join reasons s on s.id=d.defect_reason_id where d.at>now()-interval '30 days' and not exists(select 1 from production_results x where x.reverse_of=d.id) group by 1 order by 2 desc limit 6`),
    one(`select count(*) filter(where shipped>=qty) n, count(*) filter(where shipped>=qty and last<=due_date) ok from (select l.qty,l.due_date,sum(s.qty) shipped,max(h.ship_date) last from sales_order_lines l join shipment_lines s on s.line_id=l.id join shipments h on h.id=s.shipment_id group by l.id) t where last>${TODAY}-90`),
  ]);
  const max = Math.max(1, ...defects.map((d) => d.q));
  return (
    <>
      <Live every={20} />
      <div className="head"><h1>오늘 현황</h1><div className="acts"><Link className="btn" href="/work-orders">작업지시 보기</Link></div></div>
      {denied && <p className="note">그 화면을 볼 권한이 없습니다.</p>}
      {!k!.items && u.role === "admin" && <div className="note"><p>아직 등록한 내용이 없습니다. 예시 공장으로 먼저 써 보거나, <Link href="/master">기준정보</Link>에서 품목부터 등록하세요.</p><div className="acts" style={{ marginTop: 10 }}>
        <Act path="system/sample" label="예시 데이터 넣기" kind="main" note="배관 스풀과 브래킷을 만드는 예시 공장의 품목, 설비, 주문과 직원 계정 7개를 만듭니다. 아래 비밀번호가 직원 계정에 똑같이 쓰입니다. 지우는 기능은 없으니 시험용 DB에서만 쓰세요." fields={[{ name: "password", label: "예시 직원 계정의 비밀번호", type: "password", hint: "10자 이상. 관리자 비밀번호와 다르게 정하세요" }]} /></div></div>}
      <dl className="sum">
        <div><dt>진행할 작업지시</dt><dd>{n(k!.active)}<small>건</small></dd></div>
        <div className={k!.late ? "warn" : ""}><dt>납기 지난 작업</dt><dd>{n(k!.late)}<small>건</small></dd></div>
        <div><dt>오늘 완성</dt><dd>{n(k!.made)}<small>개</small></dd></div>
        <div className={k!.bad ? "warn" : ""}><dt>오늘 불량</dt><dd>{n(k!.bad)}<small>개</small></dd></div>
        <div className={k!.nc ? "warn" : ""}><dt>처리할 불량</dt><dd>{n(k!.nc)}<small>개</small></dd></div>
        <div><dt>납기 준수율(90일)</dt><dd>{rate!.n ? <>{Math.round((rate!.ok / rate!.n) * 100)}<small>%</small></> : "-"}</dd></div>
      </dl>
      <section><h2>진행 중인 작업</h2>
        <Table head={["지시번호", "제품", "공정별 양품", "납기", "상태"]} count={live.length} empty="배포한 작업지시가 없습니다">
          {live.map((w) => <tr key={w.id}><td className="nw"><Link href={`/work-orders/${w.id}`}>{w.no}</Link></td><td>{w.item}<br /><span className="quiet">{w.partner ?? "재고용"}</span></td><td><Rail ops={w.ops} /></td><td className={`nw ${w.late ? "warn" : ""}`}>{w.due_date ?? "-"}</td><td><St s={w.status} names={woStatus} /></td></tr>)}
        </Table>
      </section>
      <div className="two">
        <section><h2>7일 안에 나가야 할 주문</h2>
          <Table head={["납기", "거래처와 제품", ["완성/주문"], ["출하"]]} count={lines.length} empty="7일 안에 납기인 주문이 없습니다">
            {lines.map((l) => <tr key={l.id}><td className="nw"><Link href={`/orders/${l.order_id}`}>{l.due_date}</Link></td><td>{l.partner}<br /><span className="quiet">{l.item}</span></td><td className="n">{n(l.made)}/{n(l.qty)}</td><td className="n">{n(l.shipped)}</td></tr>)}
          </Table>
        </section>
        <section><h2>안전재고보다 적은 자재</h2>
          <Table head={["자재", ["쓸 수 있는 수량"], ["안전재고"]]} count={low.length} empty="부족한 자재가 없습니다">
            {low.map((i) => <tr key={i.id}><td>{i.name}<br /><span className="quiet">{i.code}</span></td><td className="n warn">{n(i.q)} {i.unit}</td><td className="n">{n(i.safety_stock)}</td></tr>)}
          </Table>
        </section>
        {defects.length > 0 && <section><h2>30일 불량 원인</h2>{defects.map((d) => <div className="hbar" key={d.name}><span>{d.name}</span><div><i style={{ width: `${(d.q / max) * 100}%` }} /></div><b>{d.q}개</b></div>)}</section>}
      </div>
    </>
  );
}
