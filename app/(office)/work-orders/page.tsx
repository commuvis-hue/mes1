import Link from "next/link";
import Act from "@/components/Act";
import { Rail, St, Table } from "@/components/Bits";
import { can, need, OFFICE } from "@/lib/auth";
import { n, today, woStatus } from "@/lib/labels";
import { opts, progress, workOrders } from "@/lib/queries";
export const metadata = { title: "작업지시" };
const views: Record<string, [string, string]> = { live: ["진행할 작업", "w.status in('planned','confirmed','released','running','paused')"], done: ["완료·마감", "w.status in('done','closed')"], all: ["전체", "true"] };
export default async function Page({ searchParams }: { searchParams: Promise<{ v?: string }> }) {
  const u = await need(...OFFICE), q = (await searchParams).v ?? "live", v = Object.hasOwn(views, q) ? q : "live";
  const [ws, items] = await Promise.all([workOrders(views[v][1]), opts("select id value,code||' '||name label from items where kind='product' and active order by code")]);
  return (
    <>
      <div className="head"><h1>작업지시</h1><div className="acts">{can(u, "planner") && <Act path="work-orders" label="재고용 지시 만들기" title="주문 없이 만드는 작업지시" submit="만들기" fields={[{ name: "item_id", label: "제품", type: "select", options: items }, { name: "qty", label: "수량", type: "number", min: 1 }, { name: "plan_start", label: "시작 예정일", type: "date", value: today() }, { name: "due_date", label: "완료 예정일", type: "date" }, { name: "priority", label: "우선순위", type: "number", min: 1, max: 9, value: 5, hint: "1이 가장 급함" }]} />}</div></div>
      <div className="tabs">{Object.entries(views).map(([k, [t]]) => <Link key={k} href={`/work-orders?v=${k}`} aria-current={k === v ? "page" : undefined}>{t}</Link>)}</div>
      <p className="quiet">주문으로 만드는 작업지시는 수주 화면에서 만듭니다. 상태, 우선순위, 납기 순서로 보입니다.</p>
      <Table head={["지시번호", "제품", ["수량"], "공정별 양품", ["진행률"], ["우선"], "납기", "상태"]} count={ws.length} empty="해당하는 작업지시가 없습니다">
        {ws.map((w) => <tr key={w.id}><td className="nw"><Link href={`/work-orders/${w.id}`}>{w.no}</Link>{w.parent_no && <><br /><span className="quiet">{w.parent_no} 보충</span></>}</td><td>{w.item}<br /><span className="quiet">{w.partner ? `${w.partner} ${w.order_no}` : "재고용"}</span></td><td className="n">{n(w.qty)}</td><td><Rail ops={w.ops} /></td><td className="n">{progress(w)}%</td><td className="n">{w.priority}</td><td className={`nw ${w.late ? "warn" : ""}`}>{w.due_date ?? "-"}</td><td><St s={w.status} names={woStatus} /></td></tr>)}
      </Table>
    </>
  );
}
