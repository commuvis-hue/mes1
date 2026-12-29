import { one, rows, type Db, type Row, TODAY } from "../db";
import { type Ctx, date, Fail, int, is, lockLot, locId, lotAt, move, must, nextNo, opt, qty as pos, ref, type Routes, text } from "../core";

const ACTIVE = ["released", "running", "paused"];

export async function createWo(c: Ctx, p: { item_id: number; qty: number; line_id?: number | null; parent_id?: number | null; due_date?: string | null; plan_start?: string | null; priority?: number }) {
  const { db } = c;
  const i = await must(db, "select * from items where id=$1 and kind='product'", [p.item_id], "제품");
  const bom = await one("select id from bom_versions where item_id=$1 and active", [i.id], db);
  const rt = await one("select id from routing_versions where item_id=$1 and active", [i.id], db);
  if (!bom || !rt) throw new Fail(`${i.name}: ${!bom ? "BOM(자재 구성)" : "공정 순서"}이 없습니다. 기준정보에서 먼저 등록하세요`);
  const no = await nextNo(db, "WO");
  const w = (await one(`insert into work_orders(no,line_id,parent_id,item_id,qty,bom_id,routing_id,drawing_no,drawing_rev,priority,plan_start,due_date,created_by)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) returning id,no`, [no, p.line_id ?? null, p.parent_id ?? null, i.id, p.qty, bom.id, rt.id, i.drawing_no, i.drawing_rev, p.priority ?? 5, p.plan_start ?? null, p.due_date ?? null, c.user.id], db))!;
  await rows("insert into operations(wo_id,seq,process,std_minutes,is_inspection) select $1,seq,process,std_minutes,is_inspection from routing_steps where routing_id=$2", [w.id, rt.id], db);
  return w;
}
/** 공정작업과 그 작업지시를 함께 잠급니다. 항상 작업지시를 먼저 잠가 교착을 막습니다. */
async function lockOp(c: Ctx, id: number) {
  const o = await must(c.db, "select wo_id from operations where id=$1", [id], "공정작업");
  const w = (await one("select * from work_orders where id=$1 for update", [o.wo_id], c.db))!;
  const op = (await one("select * from operations where id=$1 for update", [id], c.db))!;
  if (!ACTIVE.includes(w.status)) throw new Fail(`작업할 수 없는 상태입니다(${w.no})`);
  if (!is(c.user, "leader", "quality") && op.worker_id && op.worker_id !== c.user.id) throw new Fail("다른 작업자에게 배정된 작업입니다", 403);
  if (op.is_inspection && !is(c.user, "quality", "leader")) throw new Fail("검사 공정은 품질 담당자나 반장이 입력합니다", 403);
  return { w, op };
}
async function drawingOk(c: Ctx, w: Row) {
  const i = (await one("select drawing_rev from items where id=$1", [w.item_id], c.db))!;
  if ((i.drawing_rev ?? "") !== (w.drawing_rev ?? "")) throw new Fail(`도면이 ${i.drawing_rev} 개정으로 바뀌었습니다. 새 도면을 확인한 뒤 계속하세요`, 409);
}
const event = (c: Ctx, op: number, kind: string, reason: number | null = null) => rows("insert into operation_events(op_id,kind,reason_id,user_id) values($1,$2,$3,$4)", [op, kind, reason, c.user.id], c.db);

/** 수량으로 공정과 작업지시의 상태를 다시 계산 */
export async function settle(db: Db, wo: number) {
  const ops = await rows("select o.*,q.avail from operations o join op_qty q on q.op_id=o.id where o.wo_id=$1 order by o.seq", [wo], db);
  let before = true;
  for (const o of ops) {
    const done: boolean = before && o.avail === 0;
    const next = done ? "done" : o.status === "done" || o.avail <= 0 ? "waiting" : o.status;
    if (next !== o.status) await rows(`update operations set status=$2, run_seconds=case when $2='done' then 0 else run_seconds end, run_from=null where id=$1`, [o.id, next], db);
    o.status = next;
    before = done;
  }
  const w = (await one("select status from work_orders where id=$1", [wo], db))!;
  if (!["released", "running", "paused", "done"].includes(w.status)) return;
  const open = await one("select 1 from nonconformities where wo_id=$1 and not voided and open_qty>0", [wo], db);
  const touched = await one("select 1 from operation_events e join operations o on o.id=e.op_id where o.wo_id=$1 limit 1", [wo], db);
  const s = before && !open ? "done" : ops.some((o) => o.status === "running") ? "running" : ops.some((o) => o.status === "paused") ? "paused" : touched ? "running" : "released";
  if (s !== w.status) await rows("update work_orders set status=$2,done_at=case when $2='done' then now() else null end where id=$1", [wo, s], db);
}
async function woStep(c: Ctx, from: string[], to: string, msg: string) {
  const w = await must(c.db, "select * from work_orders where id=$1 for update", [c.id], "작업지시");
  if (!from.includes(w.status)) throw new Fail(msg);
  await rows("update work_orders set status=$2,version=version+1 where id=$1", [w.id, to], c.db);
  c.log = { target: w.no, before: { status: w.status }, after: { status: to } };
  return w;
}

export const production: Routes = {
  "work-orders": [["planner"], async (c) => {
    const { db, b } = c;
    const q = int(b.qty, "지시 수량", 1);
    let item = ref(b.item_id), due = b.due_date ? date(b.due_date, "완료 예정일") : null;
    const line = ref(b.line_id);
    if (line) {
      const l = await must(db, "select l.*,o.cancelled_at from sales_order_lines l join sales_orders o on o.id=l.order_id where l.id=$1 for update of l", [line], "수주 품목");
      if (l.cancelled_at) throw new Fail("취소된 수주입니다");
      const made = (await one("select coalesce(sum(qty),0) q from work_orders where line_id=$1 and parent_id is null and status<>'cancelled'", [line], db))!.q;
      if (q > l.qty - made) throw new Fail(`이 주문에서 더 지시할 수 있는 수량은 ${l.qty - made}개입니다`);
      item = l.item_id; due ??= l.due_date;
    }
    if (!item) throw new Fail("제품을 선택하세요");
    const w = await createWo(c, { item_id: item, qty: q, line_id: line, due_date: due, plan_start: b.plan_start ? date(b.plan_start, "시작 예정일") : null, priority: b.priority ? int(b.priority, "우선순위", 1, 9) : 5 });
    c.log.target = w.no;
    return { ...w, go: `/work-orders/${w.id}` };
  }],
  "work-orders/:id/update": [["planner"], async (c) => {
    const w = await must(c.db, "select * from work_orders where id=$1 for update", [c.id], "작업지시");
    if (["done", "closed", "cancelled"].includes(w.status)) throw new Fail("완료되거나 취소된 작업지시는 바꿀 수 없습니다");
    if (Number(c.b.version) !== w.version) throw new Fail("다른 사람이 먼저 바꿨습니다. 새로고침한 뒤 다시 시도하세요", 409);
    const q = int(c.b.qty, "지시 수량", 1), p = int(c.b.priority, "우선순위", 1, 9);
    const f = (await one("select good+defect-rework_in used from op_qty q join operations o on o.id=q.op_id where q.wo_id=$1 order by q.seq limit 1", [w.id], c.db))!;
    if (q < f.used) throw new Fail(`이미 만든 수량(${f.used})보다 적게 줄일 수 없습니다`);
    if (w.line_id && !w.parent_id && q > w.qty) {
      const l = (await one("select qty from sales_order_lines where id=$1 for update", [w.line_id], c.db))!;
      const other = (await one("select coalesce(sum(qty),0) q from work_orders where line_id=$1 and parent_id is null and status<>'cancelled' and id<>$2", [w.line_id, w.id], c.db))!.q;
      if (q + other > l.qty) throw new Fail(`주문 수량을 넘습니다. 최대 ${l.qty - other}개`);
    }
    const start = c.b.plan_start ? date(c.b.plan_start, "시작 예정일") : null, due = c.b.due_date ? date(c.b.due_date, "완료 예정일") : null;
    await rows("update work_orders set qty=$2,priority=$3,plan_start=$4,due_date=$5,version=version+1 where id=$1", [w.id, q, p, start, due], c.db);
    await settle(c.db, w.id);
    c.log = { target: w.no, before: { qty: w.qty, priority: w.priority, plan_start: w.plan_start, due_date: w.due_date }, after: { qty: q, priority: p, plan_start: start, due_date: due }, reason: opt(c.b.reason) ?? undefined };
  }],
  "work-orders/:id/confirm": [["planner"], async (c) => { await woStep(c, ["planned"], "confirmed", "계획 상태에서만 확정할 수 있습니다"); }],
  "work-orders/:id/release": [["planner", "leader"], async (c) => {
    const w = await woStep(c, ["confirmed"], "released", "확정된 작업지시만 배포할 수 있습니다");
    // 배포하는 시점의 도면 개정을 고정
    await rows("update work_orders w set drawing_no=i.drawing_no,drawing_rev=i.drawing_rev from items i where i.id=w.item_id and w.id=$1", [w.id], c.db);
  }],
  "work-orders/:id/cancel": [["planner"], async (c) => {
    const w = await woStep(c, ["planned", "confirmed", "released"], "cancelled", "작업을 시작했거나 끝난 작업지시는 취소할 수 없습니다");
    if (await one("select 1 from production_results r join operations o on o.id=r.op_id where o.wo_id=$1 union all select 1 from material_consumption where wo_id=$1 limit 1", [w.id], c.db)) throw new Fail("실적이나 자재 투입이 있어 취소할 수 없습니다");
    c.log.reason = text(c.b.reason, "취소 사유");
  }],
  "work-orders/:id/close": [["planner"], async (c) => { await woStep(c, ["done"], "closed", "완료된 작업지시만 마감할 수 있습니다"); }],
  "work-orders/:id/ack-drawing": [["planner", "leader", "worker", "quality"], async (c) => {
    const w = await must(c.db, "select w.*,i.drawing_no ino,i.drawing_rev irev from work_orders w join items i on i.id=w.item_id where w.id=$1 for update of w", [c.id], "작업지시");
    if (!ACTIVE.includes(w.status)) throw new Fail("배포된 작업지시가 아닙니다");
    if (String(c.b.rev ?? "") !== (w.irev ?? "")) throw new Fail("도면이 다시 바뀌었습니다. 새로고침한 뒤 확인하세요", 409);
    await rows("update work_orders set drawing_no=$2,drawing_rev=$3,version=version+1 where id=$1", [w.id, w.ino, w.irev], c.db);
    c.log = { target: w.no, before: { drawing_rev: w.drawing_rev }, after: { drawing_rev: w.irev }, reason: "새 도면 확인" };
  }],

  "operations/:id/assign": [["planner", "leader"], async (c) => {
    const o = await must(c.db, "select o.*,w.no,w.status wst from operations o join work_orders w on w.id=o.wo_id where o.id=$1 for update of o", [c.id], "공정작업");
    if (o.status === "running") throw new Fail("작업 중에는 배정을 바꿀 수 없습니다. 먼저 일시정지하세요");
    if (["done", "closed", "cancelled"].includes(o.wst) || o.status === "done") throw new Fail("이미 끝난 공정입니다");
    const eq = ref(c.b.equipment_id), wk = ref(c.b.worker_id);
    if (eq) await must(c.db, "select 1 from equipment where id=$1 and process=$2 and active", [eq, o.process], `${o.process} 설비`);
    if (wk) await must(c.db, "select 1 from users where id=$1 and active", [wk], "작업자");
    await rows("update operations set equipment_id=$2,worker_id=$3 where id=$1", [o.id, eq, wk], c.db);
    c.log = { target: `${o.no} ${o.process}`, before: { equipment_id: o.equipment_id, worker_id: o.worker_id }, after: { equipment_id: eq, worker_id: wk } };
  }],
  "operations/:id/start": [["worker", "leader", "quality"], async (c) => {
    const { w, op } = await lockOp(c, c.id);
    if (op.status === "running") throw new Fail("이미 작업 중입니다");
    await drawingOk(c, w);
    const a = (await one("select avail from op_qty where op_id=$1", [op.id], c.db))!.avail;
    if (a <= 0) throw new Fail("앞 공정에서 넘어온 수량이 없습니다");
    const eq = ref(c.b.equipment_id) ?? op.equipment_id;
    if (eq) await must(c.db, "select 1 from equipment where id=$1 and process=$2 and active", [eq, op.process], `${op.process} 설비`);
    else if (await one("select 1 from equipment where process=$1 and active", [op.process], c.db)) throw new Fail("사용할 설비를 선택하세요");
    await rows("update operations set status='running',run_from=now(),equipment_id=$2,worker_id=coalesce(worker_id,$3) where id=$1", [op.id, eq, c.user.id], c.db);
    await event(c, op.id, op.status === "paused" ? "resume" : "start");
    await settle(c.db, w.id);
    c.log.target = `${w.no} ${op.process}`;
  }],
  "operations/:id/pause": [["worker", "leader", "quality"], async (c) => {
    const { w, op } = await lockOp(c, c.id);
    if (op.status !== "running") throw new Fail("작업 중이 아닙니다");
    const r = await must(c.db, "select id,name from reasons where id=$1 and kind='pause'", [ref(c.b.reason_id)], "정지 사유");
    await rows("update operations set status='paused',run_seconds=run_seconds+extract(epoch from now()-run_from)::int,run_from=null where id=$1", [op.id], c.db);
    await event(c, op.id, "pause", r.id);
    await settle(c.db, w.id);
    c.log = { target: `${w.no} ${op.process}`, reason: r.name };
  }],
  "operations/:id/results": [["worker", "leader", "quality"], async (c) => {
    const { db, b } = c;
    const { w, op } = await lockOp(c, c.id);
    if (op.status !== "running") throw new Fail("작업을 시작한 뒤 실적을 입력하세요");
    await drawingOk(c, w);
    const good = int(b.good || 0, "양품"), defect = int(b.defect || 0, "불량");
    if (!good && !defect) throw new Fail("수량을 입력하세요");
    const reason = defect ? (await must(db, "select id from reasons where id=$1 and kind='defect'", [ref(b.defect_reason_id)], "불량 사유")).id : null;
    const a = (await one("select avail from op_qty where op_id=$1", [op.id], db))!.avail;
    if (good + defect > a) throw new Fail(`남은 수량은 ${a}개입니다. 계획보다 많이 입력할 수 없습니다`);
    const r = (await one(`insert into production_results(op_id,worker_id,equipment_id,good,defect,defect_reason_id,work_seconds,memo)
      values($1,$2,$3,$4,$5,$6,$7+coalesce(extract(epoch from now()-$8::timestamptz),0)::int,$9) returning id`, [op.id, c.user.id, op.equipment_id, good, defect, reason, op.run_seconds, op.run_from, opt(b.memo)], db))!;
    await rows("update operations set run_seconds=0,run_from=now() where id=$1", [op.id], db);

    if (op.is_inspection) {
      const specs = await rows("select * from inspection_specs where item_id=$1 order by id", [w.item_id], db);
      let bad = false;
      for (const s of specs) {
        const v = b.measured?.[s.id];
        if (v == null || v === "") throw new Fail(`${s.name} 측정값을 입력하세요`);
        const x = Number(v);
        if (!Number.isFinite(x)) throw new Fail(`${s.name}: 숫자를 입력하세요`);
        const ok = (s.lower == null || x >= s.lower) && (s.upper == null || x <= s.upper);
        bad ||= !ok;
        await rows("insert into inspections(result_id,name,unit,lower,upper,value,verdict,user_id) values($1,$2,$3,$4,$5,$6,$7,$8)", [r.id, s.name, s.unit, s.lower, s.upper, x, ok ? "pass" : "fail", c.user.id], db);
      }
      if (bad && good) throw new Fail("측정값이 기준을 벗어나 양품으로 등록할 수 없습니다. 합격품과 불량품을 나누어 입력하세요");
      if (!specs.length) await rows("insert into inspections(result_id,name,verdict,user_id) values($1,'육안 검사',$2,$3)", [r.id, defect ? "fail" : "pass", c.user.id], db);
    }
    if (defect) {
      const no = await nextNo(db, "NC");
      await rows("insert into nonconformities(no,result_id,op_id,wo_id,reason_id,qty,open_qty) values($1,$2,$3,$4,$5,$6,$6)", [no, r.id, op.id, w.id, reason, defect], db);
    }
    const last = await one("select 1 from operations where wo_id=$1 and seq>$2", [w.id, op.seq], db);
    if (!last && good) {
      let lot = await one("select * from lots where wo_id=$1 for update", [w.id], db);
      if (!lot) {
        const inspected = await one("select 1 from operations where wo_id=$1 and is_inspection", [w.id], db);
        lot = (await one("insert into lots(no,item_id,wo_id,quality) values($1,$2,$3,$4) returning *", [await nextNo(db, "L", 4), w.item_id, w.id, inspected ? "pass" : "hold"], db))!;
      }
      await move(c, "produce", lot.id, await locId(db, "FG"), good, w.no);
    }
    await settle(db, w.id);
    c.log = { target: `${w.no} ${op.process}`, after: { good, defect } };
    return { result_id: r.id };
  }],
  "results/:id/reverse": [["leader", "planner"], async (c) => {
    const { db } = c;
    const reason = text(c.b.reason, "정정 사유");
    const r0 = await must(db, `select r.*,o.wo_id,o.seq,o.process,((r.at at time zone 'Asia/Seoul')::date=${TODAY}) is_today from production_results r join operations o on o.id=r.op_id where r.id=$1`, [c.id], "실적");
    const w = (await one("select * from work_orders where id=$1 for update", [r0.wo_id], db))!;
    if (w.status === "closed") throw new Fail("마감한 작업지시의 실적은 정정할 수 없습니다");
    if (r0.reverse_of) throw new Fail("정정 기록은 다시 정정할 수 없습니다");
    if (await one("select 1 from production_results where reverse_of=$1", [r0.id], db)) throw new Fail("이미 정정한 실적입니다");
    if (!r0.is_today && !is(c.user, "planner")) throw new Fail("지난 날짜의 실적은 생산관리만 정정할 수 있습니다", 403);
    const next = await one("select q.avail,o.process from op_qty q join operations o on o.id=q.op_id where q.wo_id=$1 and q.seq>$2 order by q.seq limit 1", [w.id, r0.seq], db);
    if (next && next.avail < r0.good) throw new Fail(`다음 공정(${next.process})에서 이미 작업한 수량입니다. 다음 공정 실적부터 정정하세요`);
    const nc = await one("select * from nonconformities where result_id=$1 for update", [r0.id], db);
    if (nc) {
      if (nc.open_qty !== nc.qty) throw new Fail("불량 처리를 이미 결정한 실적은 정정할 수 없습니다");
      await rows("update nonconformities set voided=true,open_qty=0 where id=$1", [nc.id], db);
    }
    if (!next && r0.good) {
      const lot = await one("select * from lots where wo_id=$1 for update", [w.id], db);
      const fg = await locId(db, "FG");
      if (!lot || (await lotAt(db, lot.id, fg)) < r0.good) throw new Fail("이미 출하한 제품의 실적은 정정할 수 없습니다");
      await move(c, "reverse", lot.id, fg, -r0.good, w.no, reason);
    }
    await rows("insert into production_results(op_id,worker_id,equipment_id,good,defect,work_seconds,reverse_of,memo) values($1,$2,$3,$4,$5,$6,$7,$8)", [r0.op_id, c.user.id, r0.equipment_id, -r0.good, -r0.defect, -r0.work_seconds, r0.id, reason], db);
    await settle(db, w.id);
    c.log = { target: `${w.no} ${r0.process}`, before: { good: r0.good, defect: r0.defect }, after: { good: 0, defect: 0 }, reason };
  }],
  "operations/:id/materials": [["worker", "leader", "store", "quality"], async (c) => {
    const { db, b } = c;
    const o = await must(db, "select wo_id,process,worker_id from operations where id=$1", [c.id], "공정작업");
    const w = (await one("select * from work_orders where id=$1 for update", [o.wo_id], db))!;
    if (!ACTIVE.includes(w.status)) throw new Fail("작업할 수 없는 상태입니다");
    if (c.user.role === "worker" && o.worker_id && o.worker_id !== c.user.id) throw new Fail("다른 작업자에게 배정된 작업입니다", 403);
    const q = pos(b.qty, "투입 수량");
    const lot = await lockLot(c, { no: text(b.lot_no, "LOT 번호", 60) });
    if (lot.quality !== "pass") throw new Fail("수입검사에 합격한 LOT만 투입할 수 있습니다");
    const inBom = await one("select 1 from bom_lines where bom_id=$1 and material_id=$2", [w.bom_id, lot.item_id], db);
    if (!inBom && !(is(c.user, "quality") && opt(b.memo))) throw new Fail("이 제품의 자재 구성에 없는 자재입니다. 대체 자재는 품질 담당자가 사유를 적어 투입합니다");
    const fl = await locId(db, "FLOOR"), have = await lotAt(db, lot.id, fl);
    if (q > have) throw new Fail(`현장에 있는 수량은 ${have}입니다. 창고 불출을 먼저 확인하세요`);
    await move(c, "consume", lot.id, fl, -q, w.no, opt(b.memo));
    await rows("insert into material_consumption(op_id,wo_id,lot_id,qty,user_id) values($1,$2,$3,$4,$5)", [c.id, w.id, lot.id, q, c.user.id], db);
    c.log = { target: `${w.no} ${o.process}`, after: { lot: lot.no, qty: q }, reason: opt(b.memo) ?? undefined };
  }],
  "consumptions/:id/reverse": [["leader", "store"], async (c) => {
    const m = await must(c.db, "select m.*,w.no,w.status,l.no lot from material_consumption m join work_orders w on w.id=m.wo_id join lots l on l.id=m.lot_id where m.id=$1 for update of w", [c.id], "자재 투입");
    const reason = text(c.b.reason, "정정 사유");
    if (m.reverse_of || (await one("select 1 from material_consumption where reverse_of=$1", [m.id], c.db))) throw new Fail("이미 정정한 투입입니다");
    if (m.status === "closed") throw new Fail("마감한 작업지시입니다");
    await lockLot(c, { id: m.lot_id });
    await rows("insert into material_consumption(op_id,wo_id,lot_id,qty,reverse_of,user_id) values($1,$2,$3,$4,$5,$6)", [m.op_id, m.wo_id, m.lot_id, -m.qty, m.id, c.user.id], c.db);
    await move(c, "reverse", m.lot_id, await locId(c.db, "FLOOR"), m.qty, m.no, reason);
    c.log = { target: m.no, before: { lot: m.lot, qty: m.qty }, reason };
  }],
  "nonconformities/:id/decide": [["quality", "planner"], async (c) => {
    const { db, b } = c;
    const n0 = await must(db, "select wo_id from nonconformities where id=$1", [c.id], "부적합");
    const w = (await one("select * from work_orders where id=$1 for update", [n0.wo_id], db))!;
    const nc = (await one("select n.*,o.seq from nonconformities n join operations o on o.id=n.op_id where n.id=$1 for update of n", [c.id], db))!;
    const q = int(b.qty, "처리 수량", 1);
    if (nc.voided || q > nc.open_qty) throw new Fail(`처리할 수 있는 수량은 ${nc.open_qty}개입니다`);
    let target = null, extra: Row | null = null;
    if (b.kind === "rework") {
      const t = await must(db, "select id,seq,process from operations where id=$1 and wo_id=$2", [ref(b.target_op_id), w.id], "재작업 공정");
      if (t.seq > nc.seq) throw new Fail("불량이 나온 공정이나 그 앞 공정을 선택하세요");
      target = t.id;
      await rows("update operations set rework_in=rework_in+$2 where id=$1", [t.id, q], db);
    } else if (b.kind === "scrap") {
      if (b.replace !== false && b.replace !== "no") extra = await createWo(c, { item_id: w.item_id, qty: q, line_id: w.line_id, parent_id: w.id, due_date: w.due_date, priority: 1 });
    } else throw new Fail("재작업과 폐기 중에서 선택하세요");
    await rows("insert into nc_decisions(nc_id,kind,qty,target_op_id,new_wo_id,memo,user_id) values($1,$2,$3,$4,$5,$6,$7)", [nc.id, b.kind, q, target, extra?.id ?? null, opt(b.memo), c.user.id], db);
    await rows("update nonconformities set open_qty=open_qty-$2 where id=$1", [nc.id, q], db);
    await settle(db, w.id);
    c.log = { target: nc.no, after: { kind: b.kind, qty: q, new_wo: extra?.no }, reason: opt(b.memo) ?? undefined };
    return extra ? { message: `보충 작업지시 ${extra.no}를 만들었습니다` } : undefined;
  }],
};
