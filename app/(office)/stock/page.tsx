import Link from "next/link";
import Act from "@/components/Act";
import { St, Table } from "@/components/Bits";
import { can, need, OFFICE } from "@/lib/auth";
import { rows } from "@/lib/db";
import { lotQuality, n, txKind, when } from "@/lib/labels";
import { lotList, opts } from "@/lib/queries";
export const metadata = { title: "재고" };
const tabs = { item: "품목별", lot: "LOT별", tx: "입출고 내역" } as const;
export default async function Page({ searchParams }: { searchParams: Promise<{ t?: string; q?: string }> }) {
  const u = await need(...OFFICE), s = await searchParams, t = (Object.hasOwn(tabs, s.t ?? "") ? s.t : "item") as keyof typeof tabs, q = (s.q ?? "").slice(0, 60);
  const [mats, sup] = await Promise.all([opts("select id value,code||' '||name||' ('||unit||')' label from items where kind='material' and active order by code"), opts("select id value,name label from partners where kind='supplier' and active order by name")]);
  return (
    <>
      <div className="head"><h1>재고</h1><div className="acts">{can(u, "store") && <Act path="receipts" label="자재 입고" kind="main" fields={[{ name: "item_id", label: "자재", type: "select", options: mats }, { name: "qty", label: "수량", type: "number", step: "0.001", min: 0 }, { name: "partner_id", label: "공급처", type: "select", options: sup, required: false }, { name: "heat_no", label: "제조 번호(히트 번호)", required: false }, { name: "cert_url", label: "성적서 링크", required: false, placeholder: "https://", hint: "파일은 회사 드라이브에 두고 주소만 넣습니다" }]} />}</div></div>
      <div className="tabs">{Object.entries(tabs).map(([k, v]) => <Link key={k} href={`/stock?t=${k}`} aria-current={k === t ? "page" : undefined}>{v}</Link>)}</div>
      {t === "item" ? <Items /> : t === "lot" ? <Lots q={q} /> : <Txs />}
    </>
  );
}
async function Items() {
  const r = await rows(`select i.*,coalesce(sum(t.qty) filter(where c.code='WH'),0) wh,coalesce(sum(t.qty) filter(where c.is_floor),0) floor,coalesce(sum(t.qty) filter(where c.code='FG'),0) fg,coalesce(sum(t.qty) filter(where l.quality='pass'),0) ok
    from items i left join lots l on l.item_id=i.id left join inventory_tx t on t.lot_id=l.id left join locations c on c.id=t.location_id where i.active group by i.id order by i.kind,i.code`);
  return <Table head={["품목", ["자재창고"], ["현장"], ["완제품창고"], ["합격 수량"], ["안전재고"]]} count={r.length}>{r.map((i) => <tr key={i.id}><td><Link href={`/stock?t=lot&q=${encodeURIComponent(i.code)}`}>{i.name}</Link> <span className="quiet">{i.code}</span></td><td className="n">{n(i.wh)}</td><td className="n">{n(i.floor)}</td><td className="n">{n(i.fg)}</td><td className={`n ${i.ok < i.safety_stock ? "warn" : ""}`}>{n(i.ok)} {i.unit}</td><td className="n">{i.safety_stock ? n(i.safety_stock) : "-"}</td></tr>)}</Table>;
}
async function Lots({ q }: { q: string }) {
  const r = await lotList("($1='' or l.no ilike '%'||$1||'%' or i.code ilike '%'||$1||'%' or i.name ilike '%'||$1||'%' or l.heat_no ilike '%'||$1||'%')", [q.replace(/[%_\\]/g, "\\$&")]);
  return <><form className="filter"><input type="hidden" name="t" value="lot" /><input name="q" defaultValue={q} aria-label="LOT, 품번, 품명, 제조 번호" placeholder="LOT, 품번, 품명, 제조 번호" size={28} /><button className="btn">찾기</button></form>
    <Table head={["LOT", "품목", "제조 번호", ["자재창고"], ["현장"], ["완제품창고"], "품질"]} count={r.length} empty="해당하는 LOT가 없습니다">{r.map((l) => <tr key={l.id}><td className="nw"><Link href={`/stock/${l.id}`}>{l.no}</Link></td><td>{l.item} <span className="quiet">{l.code}</span></td><td>{l.heat_no ?? l.wo_no ?? "-"}</td><td className="n">{n(l.wh)}</td><td className="n">{n(l.floor)}</td><td className="n">{n(l.fg)}</td><td><St s={l.quality} names={lotQuality} /></td></tr>)}</Table></>;
}
async function Txs() {
  const r = await rows("select t.*,l.no,i.name item,i.unit,c.name loc,u.name who from inventory_tx t join lots l on l.id=t.lot_id join items i on i.id=l.item_id join locations c on c.id=t.location_id left join users u on u.id=t.user_id order by t.id desc limit 200");
  return <><Table head={["시각", "구분", "LOT", "품목", "위치", ["수량"], "근거", "담당"]} count={r.length}>{r.map((t) => <tr key={t.id}><td className="nw">{when(t.at)}</td><td className="nw">{txKind[t.kind]}</td><td className="nw"><Link href={`/stock/${t.lot_id}`}>{t.no}</Link></td><td>{t.item}</td><td className="nw">{t.loc}</td><td className="n">{t.qty > 0 ? "+" : ""}{n(t.qty)} {t.unit}</td><td>{t.ref}{t.memo && <span className="quiet"> {t.memo}</span>}</td><td>{t.who}</td></tr>)}</Table><p className="quiet">최근 200건입니다. 입출고 기록은 고치거나 지울 수 없고, 잘못된 기록은 반대 기록으로 바로잡습니다.</p></>;
}
