import Link from "next/link";
import { notFound } from "next/navigation";
import Act from "@/components/Act";
import { St, Table } from "@/components/Bits";
import { can, need, OFFICE } from "@/lib/auth";
import { rows } from "@/lib/db";
import { lotQuality, n, txKind, when } from "@/lib/labels";
import { lotList } from "@/lib/queries";
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const u = await need(...OFFICE), id = Number((await params).id);
  if (!Number.isInteger(id) || id > 2e9) notFound();
  const l = (await lotList("l.id=$1", [id]))[0];
  if (!l) notFound();
  const [tx, ins, loc] = await Promise.all([
    rows("select t.*,c.name loc,u.name who from inventory_tx t join locations c on c.id=t.location_id left join users u on u.id=t.user_id where lot_id=$1 order by t.id desc limit 300", [id]),
    rows("select x.*,u.name who from inspections x left join users u on u.id=x.user_id where x.lot_id=$1 or x.result_id in(select r.id from production_results r join operations o on o.id=r.op_id where o.wo_id=$2) order by x.id desc limit 200", [id, l.wo_id]),
    rows("select id,name from locations order by id"),
  ]);
  const amount = (label: string, max: number) => [{ name: "qty", label, type: "number" as const, step: "0.001", min: 0, max, value: max, hint: `최대 ${n(max)} ${l.unit}` }];
  return (
    <>
      <div className="head"><div><h1>{l.no} <St s={l.quality} names={lotQuality} /></h1><p>{l.item} ({l.code})</p></div>
        <div className="acts">
          {can(u, "quality") && <Act path={`lots/${id}/inspect`} label={l.quality === "hold" ? "검사 판정" : "판정 변경"} kind={l.quality === "hold" ? "main" : ""} submit="저장" fields={[{ name: "verdict", label: "판정", type: "select", options: [{ value: "pass", label: "합격" }, { value: "fail", label: "불합격" }] }, { name: "memo", label: "내용", type: "textarea", required: false, hint: "불합격이면 사유를 꼭 적으세요" }]} />}
          {can(u, "store") && l.wh > 0 && l.quality === "pass" && <Act path={`lots/${id}/issue`} label="현장으로 불출" kind="main" submit="불출" fields={amount("불출 수량", l.wh)} />}
          {can(u, "store", "leader") && l.floor > 0 && <Act path={`lots/${id}/return`} label="창고로 반납" submit="반납" fields={amount("반납 수량", l.floor)} />}
          {can(u, "store") && <Act path={`lots/${id}/adjust`} label="실사 조정" submit="조정" fields={[{ name: "location_id", label: "위치", type: "select", options: loc.map((x) => ({ value: x.id, label: x.name })) }, { name: "qty", label: `세어 본 실제 수량(${l.unit})`, type: "number", step: "0.001", min: 0 }, { name: "reason", label: "조정 사유" }]} />}
          <Link className="btn" href={`/print/lot/${id}`} target="_blank">라벨 인쇄</Link><Link className="btn" href={`/trace?q=${l.no}`}>이력 추적</Link>
        </div></div>
      <dl className="facts"><div><dt>자재창고</dt><dd>{n(l.wh)} {l.unit}</dd></div><div><dt>현장</dt><dd>{n(l.floor)} {l.unit}</dd></div><div><dt>완제품창고</dt><dd>{n(l.fg)} {l.unit}</dd></div>{l.kind === "material" ? <><div><dt>공급처</dt><dd>{l.partner ?? "-"}</dd></div><div><dt>제조 번호</dt><dd>{l.heat_no ?? "-"}</dd></div><div><dt>성적서</dt><dd>{l.cert_url ? <a href={l.cert_url} target="_blank" rel="noreferrer">열기</a> : "-"}</dd></div></> : <div><dt>작업지시</dt><dd>{l.wo_id && <Link href={`/work-orders/${l.wo_id}`}>{l.wo_no}</Link>}</dd></div>}</dl>
      <section><h2>검사 기록</h2><Table head={["시각", "항목", ["측정값"], "기준", "판정", "내용", "검사자"]} count={ins.length} empty="검사 기록이 없습니다">{ins.map((x) => <tr key={x.id}><td className="nw">{when(x.at)}</td><td>{x.name}</td><td className="n">{x.value == null ? "-" : `${n(x.value)} ${x.unit ?? ""}`}</td><td className="nw">{x.lower == null && x.upper == null ? "-" : `${x.lower == null ? "" : n(x.lower)} ~ ${x.upper == null ? "" : n(x.upper)}`}</td><td><St s={x.verdict} names={lotQuality} /></td><td>{x.memo}</td><td>{x.who}</td></tr>)}</Table></section>
      <section><h2>입출고 내역</h2><Table head={["시각", "구분", "위치", ["수량"], "근거", "담당"]} count={tx.length}>{tx.map((t) => <tr key={t.id}><td className="nw">{when(t.at)}</td><td>{txKind[t.kind]}</td><td>{t.loc}</td><td className="n">{t.qty > 0 ? "+" : ""}{n(t.qty)}</td><td>{t.ref} <span className="quiet">{t.memo}</span></td><td>{t.who}</td></tr>)}</Table></section>
    </>
  );
}
