import { notFound } from "next/navigation";
import Act from "@/components/Act";
import { Table } from "@/components/Bits";
import { can, need, OFFICE } from "@/lib/auth";
import { one, rows } from "@/lib/db";
import { n } from "@/lib/labels";
import { opts } from "@/lib/queries";
import { itemFields } from "../fields";
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const u = await need(...OFFICE), id = Number((await params).id);
  if (!Number.isInteger(id) || id > 2e9) notFound();
  const i = await one("select * from items where id=$1", [id]);
  if (!i) notFound();
  const [bom, steps, specs, mats, old] = await Promise.all([
    rows("select b.material_id,b.qty,m.code,m.name,m.unit,v.version from bom_lines b join bom_versions v on v.id=b.bom_id join items m on m.id=b.material_id where v.item_id=$1 and v.active order by m.code", [id]),
    rows("select s.*,v.version from routing_steps s join routing_versions v on v.id=s.routing_id where v.item_id=$1 and v.active order by s.seq", [id]),
    rows("select * from inspection_specs where item_id=$1 order by id", [id]),
    opts("select id value,code||' '||name||' ('||unit||')' label from items where kind='material' and active order by code"),
    rows("select no from work_orders where item_id=$1 and status in('released','running','paused')", [id]),
  ]);
  const plan = can(u, "planner"), str = (v: any) => (v == null ? "" : String(v));
  return (
    <>
      <div className="head"><div><h1>{i.name}</h1><p>{i.code}{i.spec && ` · ${i.spec}`} · {i.kind === "product" ? "제품" : "자재"} · 단위 {i.unit}</p></div>{plan && <Act path={`items/${id}/update`} label="품목 수정" submit="저장" fields={itemFields(i)} />}</div>
      <dl className="facts"><div><dt>도면</dt><dd>{i.drawing_no ?? "-"} {i.drawing_rev && `(${i.drawing_rev} 개정)`}</dd></div><div><dt>안전재고</dt><dd>{n(i.safety_stock)} {i.unit}</dd></div>{i.kind === "product" && <div><dt>진행 중인 작업지시</dt><dd>{old.length}건</dd></div>}</dl>
      {i.kind === "product" && <>
        <p className="quiet">BOM과 공정 순서를 바꾸면 새 버전이 생깁니다. 이미 만든 작업지시는 만들 때의 버전을 그대로 씁니다.</p>
        <section><div className="sec-h"><h2>BOM(자재 구성){bom[0] && ` ${bom[0].version}판`}</h2>{plan && <Act path={`items/${id}/bom`} label={bom.length ? "새 버전 만들기" : "BOM 등록"} kind="sm" wide title="제품 1개에 드는 자재" submit="저장" fields={[{ name: "lines", label: "자재와 소요량", type: "rows", rows: bom.map((b) => ({ material_id: String(b.material_id), qty: str(b.qty) })), columns: [{ name: "material_id", label: "자재", type: "select", options: mats, wide: true, placeholder: "자재 선택" }, { name: "qty", label: "소요량", type: "number", step: "0.001", min: 0 }] }]} />}</div>
          <Table head={["자재", ["1개당 소요량"]]} count={bom.length} empty="등록한 자재가 없습니다">{bom.map((b) => <tr key={b.material_id}><td>{b.name} <span className="quiet">{b.code}</span></td><td className="n">{n(b.qty)} {b.unit}</td></tr>)}</Table></section>
        <section><div className="sec-h"><h2>공정 순서{steps[0] && ` ${steps[0].version}판`}</h2>{plan && <Act path={`items/${id}/routing`} label={steps.length ? "새 버전 만들기" : "공정 등록"} kind="sm" wide title="공정 순서" submit="저장" fields={[{ name: "lines", label: "위에서 아래 순서로 진행", type: "rows", rows: steps.map((s) => ({ process: s.process, std_minutes: str(s.std_minutes), is_inspection: s.is_inspection ? "yes" : "no" })), columns: [{ name: "process", label: "공정명", wide: true }, { name: "std_minutes", label: "개당 분", type: "number", step: "0.01", min: 0 }, { name: "is_inspection", label: "종류", type: "select", placeholder: "종류", options: [{ value: "no", label: "작업" }, { value: "yes", label: "검사" }] }] }]} />}</div>
          <Table head={["순서", "공정", "종류", ["1개당 기준 시간"]]} count={steps.length} empty="등록한 공정이 없습니다">{steps.map((s, k) => <tr key={s.seq}><td>{k + 1}</td><td>{s.process}</td><td>{s.is_inspection ? "검사" : "작업"}</td><td className="n">{n(s.std_minutes)}분</td></tr>)}</Table></section>
        <section><div className="sec-h"><h2>검사 기준</h2>{can(u, "planner", "quality") && <Act path={`items/${id}/specs`} label="기준 수정" kind="sm" wide title="검사 공정에서 잴 항목" submit="저장" fields={[{ name: "lines", label: "항목과 허용 범위", type: "rows", rows: specs.map((s) => ({ name: s.name, unit: str(s.unit), lower: str(s.lower), upper: str(s.upper) })), columns: [{ name: "name", label: "항목", wide: true }, { name: "unit", label: "단위", required: false }, { name: "lower", label: "하한", type: "number", step: "0.0001", required: false }, { name: "upper", label: "상한", type: "number", step: "0.0001", required: false }] }]} />}</div>
          <Table head={["항목", ["하한"], ["상한"], "단위"]} count={specs.length} empty="기준이 없으면 육안 검사로 기록합니다">{specs.map((s) => <tr key={s.id}><td>{s.name}</td><td className="n">{n(s.lower)}</td><td className="n">{n(s.upper)}</td><td>{s.unit}</td></tr>)}</Table></section>
      </>}
    </>
  );
}
