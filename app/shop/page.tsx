import Link from "next/link";
import { Live } from "@/components/Live";
import { need } from "@/lib/auth";
import { rows } from "@/lib/db";
import { n, opStatus } from "@/lib/labels";
export default async function Page({ searchParams }: { searchParams: Promise<{ wo?: string; p?: string }> }) {
  const u = await need("worker", "leader", "quality", "planner", "store"), s = await searchParams;
  // 작업자는 자기 작업과 담당이 정해지지 않은 작업만, 검사 공정은 품질과 반장만
  const all = await rows(`select o.*,q.avail,q.good,q.input,w.no,w.priority,w.due_date,w.qty,i.name item,i.spec,e.code eq,u.name worker,(coalesce(i.drawing_rev,'')<>coalesce(w.drawing_rev,'')) redraw
    from operations o join op_qty q on q.op_id=o.id join work_orders w on w.id=o.wo_id join items i on i.id=w.item_id left join equipment e on e.id=o.equipment_id left join users u on u.id=o.worker_id
    where w.status in('released','running','paused') and o.status<>'done' and (o.status in('running','paused') or q.avail>0) and ($1::text is null or w.no=$1)
      and ($2<>'worker' or ((o.worker_id=$3 or o.worker_id is null) and not o.is_inspection))
    order by case o.status when 'running' then 1 when 'paused' then 2 else 3 end,(o.worker_id=$3) desc nulls last,w.priority,w.due_date nulls last,w.id,o.seq limit 200`, [s.wo ?? null, u.role, u.id]);
  const ps = [...new Set(all.map((o) => o.process as string))], list = s.p ? all.filter((o) => o.process === s.p) : all;
  return (
    <>
      <Live every={15} />
      {s.wo && <p className="note">{s.wo} 작업만 보고 있습니다. <Link href="/shop">전체 보기</Link></p>}
      {!s.wo && ps.length > 1 && <nav className="acts" aria-label="공정 고르기"><Link className={`btn ${s.p ? "" : "main"}`} href="/shop">전체</Link>{ps.map((p) => <Link key={p} className={`btn ${s.p === p ? "main" : ""}`} href={`/shop?p=${encodeURIComponent(p)}`}>{p}</Link>)}</nav>}
      <div className="jobs">
        {list.map((o) => <Link key={o.id} href={`/shop/${o.id}`} className={`job ${o.status}`}><span className="p">{o.process}</span><span className="m"><strong>{o.item}</strong> <span className="quiet">{o.spec}</span><br /><span className="quiet">{o.no}, 납기 {o.due_date ?? "없음"}{o.eq && `, ${o.eq}`}{o.worker && `, ${o.worker}`}</span>{o.redraw && <><br /><span className="warn">도면이 바뀌었습니다. 확인이 필요합니다</span></>}</span><span className="q">{n(o.avail)}<small>개 남음</small><br /><small>{opStatus[o.status]}</small></span></Link>)}
      </div>
      {!list.length && <p className="panel">지금 할 수 있는 작업이 없습니다. 앞 공정이 끝나거나 새 작업지시가 배포되면 여기에 나타납니다.</p>}
    </>
  );
}
