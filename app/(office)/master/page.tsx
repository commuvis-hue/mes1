import Link from "next/link";
import Act, { type Field } from "@/components/Act";
import { Table } from "@/components/Bits";
import { can, need, OFFICE } from "@/lib/auth";
import { rows } from "@/lib/db";
import ImportItems from "./ImportItems";
import { itemFields } from "./fields";
export const metadata = { title: "기준정보" };
const tabs: Record<string, string> = { items: "품목", equipment: "설비", partners: "거래처", reasons: "불량·정지 사유" };
const use = (v?: boolean): Field[] => (v === undefined ? [] : [{ name: "active", label: "사용", type: "select", value: v ? "yes" : "no", options: [{ value: "yes", label: "사용함" }, { value: "no", label: "사용 안 함" }] }]);
export default async function Page({ searchParams }: { searchParams: Promise<{ t?: string }> }) {
  const u = await need(...OFFICE), q = (await searchParams).t ?? "", t = Object.hasOwn(tabs, q) ? q : "items", plan = can(u, "planner");
  const off = (r: any) => !r.active && <span className="quiet"> (사용 안 함)</span>;
  let body, add;
  if (t === "items") {
    const r = await rows("select i.*,(select version from bom_versions where item_id=i.id and active) bom,(select string_agg(s.process,' → ' order by s.seq) from routing_steps s join routing_versions v on v.id=s.routing_id where v.item_id=i.id and v.active) steps from items i order by kind desc,code");
    add = plan && <><ImportItems /><Act path="items" label="품목 등록" kind="main" fields={itemFields()} /></>;
    body = <Table head={["품번", "품명", "구분", "규격", "도면", "공정 순서"]} count={r.length} empty="등록한 품목이 없습니다">{r.map((i) => <tr key={i.id}><td className="nw"><Link href={`/master/${i.id}`}>{i.code}</Link></td><td>{i.name}{off(i)}</td><td>{i.kind === "product" ? "제품" : "자재"}</td><td>{i.spec}</td><td className="nw">{i.drawing_no} {i.drawing_rev}</td><td>{i.kind === "product" ? (i.steps && i.bom ? i.steps : <span className="warn">{!i.bom && "BOM 없음 "}{!i.steps && "공정 없음"}</span>) : ""}</td></tr>)}</Table>;
  } else if (t === "equipment") {
    const r = await rows("select * from equipment order by process,code"), f = (e?: any): Field[] => [{ name: "code", label: "설비번호", value: e?.code, hint: "설비 신호의 equipment 값과 같아야 합니다" }, { name: "name", label: "이름", value: e?.name }, { name: "process", label: "공정", value: e?.process, hint: "공정 순서에 쓴 이름과 똑같이 적으세요" }, ...use(e?.active)];
    add = plan && <Act path="equipment" label="설비 등록" kind="main" fields={f()} />;
    body = <Table head={["설비번호", "이름", "공정", ""]} count={r.length}>{r.map((e) => <tr key={e.id}><td>{e.code}</td><td>{e.name}{off(e)}</td><td>{e.process}</td><td>{plan && <Act path={`equipment/${e.id}/update`} label="수정" kind="sm" title="설비 수정" submit="저장" fields={f(e)} />}</td></tr>)}</Table>;
  } else if (t === "partners") {
    const ok = can(u, "planner", "sales"), r = await rows("select * from partners order by kind,code"), f = (e?: any): Field[] => [...(e ? [] : [{ name: "kind", label: "구분", type: "select" as const, options: [{ value: "customer", label: "고객사" }, { value: "supplier", label: "공급처" }] }]), { name: "code", label: "코드", value: e?.code }, { name: "name", label: "이름", value: e?.name }, { name: "contact", label: "연락처", value: e?.contact, required: false }, ...use(e?.active)];
    add = ok && <Act path="partners" label="거래처 등록" kind="main" fields={f()} />;
    body = <Table head={["코드", "이름", "구분", "연락처", ""]} count={r.length}>{r.map((e) => <tr key={e.id}><td>{e.code}</td><td>{e.name}{off(e)}</td><td>{e.kind === "customer" ? "고객사" : "공급처"}</td><td>{e.contact}</td><td>{ok && <Act path={`partners/${e.id}/update`} label="수정" kind="sm" title="거래처 수정" submit="저장" fields={f(e)} />}</td></tr>)}</Table>;
  } else {
    const ok = can(u, "planner", "quality"), r = await rows("select * from reasons order by kind,id");
    add = ok && <Act path="reasons" label="사유 등록" kind="main" fields={[{ name: "kind", label: "구분", type: "select", options: [{ value: "defect", label: "불량" }, { value: "pause", label: "정지" }] }, { name: "name", label: "사유" }]} />;
    body = <Table head={["구분", "사유", ""]} count={r.length}>{r.map((e) => <tr key={e.id}><td>{e.kind === "defect" ? "불량" : "정지"}</td><td>{e.name}{off(e)}</td><td>{ok && <Act path={`reasons/${e.id}/update`} label="수정" kind="sm" title="사유 수정" submit="저장" fields={[{ name: "name", label: "사유", value: e.name }, ...use(e.active)]} />}</td></tr>)}</Table>;
  }
  return <><div className="head"><h1>기준정보</h1><div className="acts">{add}</div></div><div className="tabs">{Object.entries(tabs).map(([k, v]) => <Link key={k} href={`/master?t=${k}`} aria-current={k === t ? "page" : undefined}>{v}</Link>)}</div>{body}</>;
}
