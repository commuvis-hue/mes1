import Link from "next/link";
import { notFound } from "next/navigation";
import { need } from "@/lib/auth";
import { one, rows } from "@/lib/db";
import { Live } from "@/components/Live";
import ShopOp from "./ShopOp";
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const u = await need("worker", "leader", "quality", "planner", "store"), id = Number((await params).id);
  if (!Number.isInteger(id) || id > 2e9) notFound();
  const o = await one(`select o.*,q.avail,q.good,q.defect,q.input,w.no,w.qty,w.due_date,w.status wst,w.bom_id,w.item_id,w.drawing_rev,i.name item,i.spec,i.drawing_no,i.drawing_rev now_rev,e.code eq,u.name worker
    from operations o join op_qty q on q.op_id=o.id join work_orders w on w.id=o.wo_id join items i on i.id=w.item_id left join equipment e on e.id=o.equipment_id left join users u on u.id=o.worker_id where o.id=$1`, [id]);
  if (!o) notFound();
  const [eq, reasons, specs, mats] = await Promise.all([
    rows("select e.id,e.code,(select w.no from operations x join work_orders w on w.id=x.wo_id where x.equipment_id=e.id and x.status='running' and x.id<>$2) busy from equipment e where process=$1 and active order by code", [o.process, id]),
    rows("select id,kind,name from reasons where active order by id"),
    o.is_inspection ? rows("select * from inspection_specs where item_id=$1 order by id", [o.item_id]) : [],
    rows(`select i.id,i.name,i.unit,b.qty*$2::int need,coalesce((select sum(m.qty) from material_consumption m join lots l on l.id=m.lot_id where m.wo_id=$1 and l.item_id=i.id),0) used,
      (select string_agg(x.no||' ('||trim(to_char(x.q,'FM999999990.999'),'.')||')',', ') from (select l.no,sum(t.qty) q from lots l join inventory_tx t on t.lot_id=l.id join locations c on c.id=t.location_id and c.is_floor where l.item_id=i.id and l.quality='pass' group by l.id having sum(t.qty)>0 order by l.id limit 3) x) lots
      from bom_lines b join items i on i.id=b.material_id where b.bom_id=$3 order by i.code`, [o.wo_id, o.qty, o.bom_id]),
  ]);
  const may = u.role === "admin" || u.role === "leader" || u.role === "quality" || (u.role === "worker" && !o.is_inspection && (!o.worker_id || o.worker_id === u.id));
  return <><Live every={20} /><Link href="/shop" className="btn" style={{ justifySelf: "start", minHeight: 48 }}>목록으로</Link><ShopOp o={o} user={u.id} may={may} eq={eq} reasons={reasons} specs={specs} mats={mats} /></>;
}
