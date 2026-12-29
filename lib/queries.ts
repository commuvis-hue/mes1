import { rows, type Row, TODAY } from "./db";

const by = (list: Row[], k: string) => list.reduce<Record<string, Row[]>>((m, r) => ((m[r[k]] ??= []).push(r), m), {});
/** 작업지시 목록과 공정별 수량 */
export async function workOrders(where = "true", params: unknown[] = [], order = "case w.status when 'running' then 1 when 'paused' then 2 when 'released' then 3 when 'confirmed' then 4 when 'planned' then 5 when 'done' then 6 else 7 end, w.priority, w.due_date nulls last, w.id desc", limit = 200) {
  const list = await rows(`select w.*,i.code,i.name item,i.unit,i.drawing_rev now_rev,o.no order_no,o.id order_id,p.name partner,pw.no parent_no,
      (w.due_date<${TODAY} and w.status not in('done','closed','cancelled')) late
    from work_orders w join items i on i.id=w.item_id left join sales_order_lines l on l.id=w.line_id left join sales_orders o on o.id=l.order_id left join partners p on p.id=o.partner_id left join work_orders pw on pw.id=w.parent_id
    where ${where} order by ${order} limit ${limit}`, params);
  const ops = by(await rows(`select q.*,o.id,o.process,o.status,o.is_inspection,o.std_minutes,o.equipment_id,o.worker_id,e.code eq,u.name worker from op_qty q join operations o on o.id=q.op_id left join equipment e on e.id=o.equipment_id left join users u on u.id=o.worker_id where q.wo_id=any($1::int[]) order by q.wo_id,q.seq`, [list.map((w) => w.id)]), "wo_id");
  return list.map((w) => ({ ...w, ops: ops[w.id] ?? [] }) as Row);
}
export const progress = (w: Row) => (w.ops.length ? Math.round((w.ops.reduce((s: number, o: Row) => s + Math.min(o.good, w.qty), 0) / (w.qty * w.ops.length)) * 100) : 0);

/** 수주 품목별 지시, 완성, 출하 수량 */
export const orderLines = (where = "true", params: unknown[] = []) => rows(`select l.*,i.code,i.name item,o.no,o.order_date,o.cancelled_at,o.memo,p.name partner,
    coalesce((select sum(qty) from work_orders w where w.line_id=l.id and parent_id is null and status<>'cancelled'),0) planned,
    coalesce((select sum(t.qty) from inventory_tx t join lots x on x.id=t.lot_id join work_orders w on w.id=x.wo_id where w.line_id=l.id and t.kind in('produce','reverse')),0) made,
    coalesce((select sum(qty) from shipment_lines s where s.line_id=l.id),0) shipped
  from sales_order_lines l join sales_orders o on o.id=l.order_id join items i on i.id=l.item_id join partners p on p.id=o.partner_id where ${where} order by l.due_date,l.id`, params);
export function orderState(ls: Row[]) {
  if (ls[0]?.cancelled_at) return "cancelled";
  if (ls.length && ls.every((l) => l.shipped >= l.qty)) return "shipped";
  if (ls.some((l) => l.shipped > 0)) return "partial";
  return ls.some((l) => l.planned > 0) ? "making" : "open";
}
export const lotList = (where = "true", params: unknown[] = []) => rows(`select l.*,i.code,i.name item,i.unit,i.kind,p.name partner,w.no wo_no,
    coalesce(sum(s.qty) filter(where lc.code='WH'),0) wh, coalesce(sum(s.qty) filter(where lc.code='FLOOR'),0) floor, coalesce(sum(s.qty) filter(where lc.code='FG'),0) fg
  from lots l join items i on i.id=l.item_id left join partners p on p.id=l.partner_id left join work_orders w on w.id=l.wo_id left join stock s on s.lot_id=l.id left join locations lc on lc.id=s.location_id
  where ${where} group by l.id,i.id,p.name,w.no order by l.id desc limit 300`, params);
export const equipmentNow = () => rows(`select e.*,s.state,s.started_at,w.no wo_no,u.name worker,
    v.vals,v.measured_at
  from equipment e left join equipment_states s on s.equipment_id=e.id and s.ended_at is null left join operations o on o.equipment_id=e.id and o.status='running' left join work_orders w on w.id=o.wo_id left join users u on u.id=o.worker_id
  left join lateral(select vals,measured_at from equipment_events where equipment_id=e.id order by measured_at desc limit 1) v on true
  where e.active order by e.process,e.code`);
export const opts = async (sql: string, params: unknown[] = []) => (await rows(sql, params)) as { value: number; label: string }[];
