import { notFound } from "next/navigation";
import { PrintButton } from "@/components/Live";
import { need, OFFICE } from "@/lib/auth";
import { rows } from "@/lib/db";
import { n, today } from "@/lib/labels";
import { qr, siteUrl } from "@/lib/qr";
import { workOrders } from "@/lib/queries";
export const dynamic = "force-dynamic";
export const metadata = { title: "작업지시서" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await need(...OFFICE, "worker");
  const id = Number((await params).id), w = Number.isInteger(id) && id < 2e9 ? (await workOrders("w.id=$1", [id]))[0] : null;
  if (!w) notFound();
  const mats = await rows("select i.code,i.name,i.unit,b.qty*$2::int need from bom_lines b join items i on i.id=b.material_id where b.bom_id=$1 order by i.code", [w.bom_id, w.qty]);
  return (
    <main className="paper">
      <div className="acts noprint"><PrintButton /><span className="quiet">뒷면은 시스템이 멈췄을 때 쓰는 기록지입니다. 양면으로 인쇄하세요.</span></div>
      <div className="top"><div><h1>작업지시서 {w.no}</h1><h2>{w.item} {n(w.qty)}{w.unit}</h2><p>{w.partner ? `${w.partner}, ${w.order_no}` : "재고용"}</p><p>도면 {w.drawing_no ?? "-"} {w.drawing_rev && `${w.drawing_rev} 개정`}</p><p>시작 {w.plan_start ?? "-"}, 완료 {w.due_date ?? "-"}, 우선순위 {w.priority}</p></div><div className="qr" dangerouslySetInnerHTML={{ __html: await qr(`${await siteUrl()}/shop/wo/${w.no}`) }} /></div>
      <section><h2>공정</h2><table><thead><tr><th>공정</th><th>설비</th><th>작업자</th><th className="n">1개당</th></tr></thead><tbody>{w.ops.map((o: any) => <tr key={o.id}><td>{o.process}</td><td>{o.eq ?? ""}</td><td>{o.worker ?? ""}</td><td className="n">{n(o.std_minutes)}분</td></tr>)}</tbody></table></section>
      <section><h2>자재</h2><table><thead><tr><th>품번</th><th>자재</th><th className="n">필요량</th></tr></thead><tbody>{mats.map((m) => <tr key={m.code}><td>{m.code}</td><td>{m.name}</td><td className="n">{n(m.need)} {m.unit}</td></tr>)}</tbody></table></section>
      <p className="quiet">출력일 {today()}. 도면이 바뀌면 이 종이보다 화면의 안내를 따르세요.</p>
      <section className="sheet2"><h2>{w.no} 수기 기록 (시스템이 멈췄을 때만)</h2><table className="blank"><thead><tr><th>공정</th><th>시작</th><th>끝</th><th>양품</th><th>불량</th><th>불량 사유</th><th>자재 LOT</th><th>작업자</th></tr></thead><tbody>{Array.from({ length: 14 }, (_, i) => <tr key={i}>{Array.from({ length: 8 }, (_, k) => <td key={k} />)}</tr>)}</tbody></table><p>복구되면 반장이 입력합니다. 입력한 사람과 날짜:</p></section>
    </main>
  );
}
