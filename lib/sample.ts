import { one, rows } from "./db";
import { type Ctx, Fail } from "./core";
import { order } from "./modules/order";
import { production } from "./modules/production";
import { stock } from "./modules/stock";
import { today } from "./labels";

/** 기획서의 예시 공장. 업무 규칙을 그대로 거쳐 만듭니다. */
export async function loadSample(c: Ctx, hash: string) {
  const { db } = c;
  await rows("select pg_advisory_xact_lock(727002)", [], db);
  if (await one("select 1 from items limit 1", [], db)) throw new Fail("이미 품목이 있어 예시 데이터를 넣을 수 없습니다");
  const ids = async (sql: string, list: unknown[][]) => { const m: Record<string, number> = {}; for (const p of list) { const r = (await one(sql, p, db))!; m[String(p[0])] = r.id; } return m; };
  const u = await ids(`insert into users(login,name,role,pw_hash) values($1,$2,$3,'${hash}') returning id`, [["sales1", "김영업", "sales"], ["plan1", "이계획", "planner"], ["lead1", "박반장", "leader"], ["work1", "최절단", "worker"], ["work2", "정용접", "worker"], ["qc1", "한품질", "quality"], ["store1", "오창고", "store"]]);
  const p = await ids("insert into partners(code,name,kind) values($1,$2,$3) returning id", [["C001", "예시중공업", "customer"], ["C002", "예시플랜트", "customer"], ["S001", "예시강관", "supplier"], ["S002", "예시용접재료", "supplier"]]);
  const i = await ids("insert into items(code,name,spec,unit,kind,drawing_no,drawing_rev,safety_stock) values($1,$2,$3,$4,$5,$6,$7,$8) returning id", [
    ["SP-80A", "배관 스풀 80A", "엘보 2, 플랜지 2", "EA", "product", "DWG-SP-080", "B", 0], ["BR-120", "서포트 브래킷", "120x80x9t", "EA", "product", "DWG-BR-120", "A", 0],
    ["PIPE-80A", "강관 80A", "SCH40", "m", "material", null, null, 30], ["ELB-80A", "엘보 90도 80A", "SCH40", "EA", "material", null, null, 20], ["FLG-80A", "플랜지 80A", "10K", "EA", "material", null, null, 20],
    ["WIRE-12", "용접 와이어", "1.2mm", "kg", "material", null, null, 15], ["PL-9T", "철판 9t", "SS400", "kg", "material", null, null, 100]]);
  const setup = async (code: string, bom: [string, number][], steps: [string, number, boolean][], specs: [string, string, number, number][]) => {
    const b = (await one("insert into bom_versions(item_id,version) values($1,1) returning id", [i[code]], db))!.id, r = (await one("insert into routing_versions(item_id,version) values($1,1) returning id", [i[code]], db))!.id;
    for (const [m, q] of bom) await rows("insert into bom_lines values($1,$2,$3)", [b, i[m], q], db);
    for (const [k, s] of steps.entries()) await rows("insert into routing_steps values($1,$2,$3,$4,$5)", [r, (k + 1) * 10, ...s], db);
    for (const s of specs) await rows("insert into inspection_specs(item_id,name,unit,lower,upper) values($1,$2,$3,$4,$5)", [i[code], ...s], db);
  };
  await setup("SP-80A", [["PIPE-80A", 2.4], ["ELB-80A", 2], ["FLG-80A", 2], ["WIRE-12", 0.35]], [["절단", 8, false], ["취부", 20, false], ["용접", 45, false], ["검사", 10, true]], [["전체 길이", "mm", 1997, 2003], ["플랜지 직각도", "mm", 0, 1.5]]);
  await setup("BR-120", [["PL-9T", 0.8], ["WIRE-12", 0.05]], [["절단", 3, false], ["가공", 6, false], ["용접", 5, false], ["검사", 2, true]], [["폭", "mm", 119.5, 120.5]]);
  const e = await ids("insert into equipment(code,name,process) values($1,$2,$3) returning id", [
    ...[1, 2].map((k) => [`SAW-0${k}`, `띠톱 절단기 ${k}호`, "절단"]), ...[1, 2, 3, 4, 5].map((k) => [`CNC-0${k}`, `머시닝센터 ${k}호`, "가공"]), ...Array.from({ length: 10 }, (_, k) => [`WLD-${String(k + 1).padStart(2, "0")}`, `용접기 ${k + 1}호`, "용접"])]);

  const run = async (table: typeof order, path: string, b: any, id = 0): Promise<any> => table[path][1]({ ...c, id, b, log: {} });
  const day = (k: number) => new Date(Date.parse(today()) + k * 864e5).toISOString().slice(0, 10);
  const lots: Record<string, any> = {};
  for (const [m, q, s, heat] of [["PIPE-80A", 120, "S001", "H24817"], ["ELB-80A", 80, "S001", "H24790"], ["FLG-80A", 80, "S001", "H24802"], ["WIRE-12", 40, "S002", null], ["PL-9T", 300, "S001", "H24755"]] as const) {
    lots[m] = await run(stock, "receipts", { item_id: i[m], qty: q, partner_id: p[s], heat_no: heat });
    await run(stock, "lots/:id/inspect", { verdict: "pass" }, lots[m].id);
    await run(stock, "lots/:id/issue", { qty: q / 2 }, lots[m].id);
  }
  await run(stock, "receipts", { item_id: i["PIPE-80A"], qty: 60, partner_id: p.S001, heat_no: "H24911" });

  await run(order, "orders", { partner_id: p.C001, order_date: day(-2), memo: "예시 주문", lines: [{ item_id: i["SP-80A"], qty: 6, due_date: day(5) }] });
  await run(order, "orders", { partner_id: p.C002, order_date: day(-1), memo: "예시 주문", lines: [{ item_id: i["BR-120"], qty: 40, due_date: day(3) }, { item_id: i["SP-80A"], qty: 10, due_date: day(12) }] });
  const lines = await rows("select l.id from sales_order_lines l order by l.id", [], db);
  const wo = async (line: number, qty: number, priority: number) => {
    const w = await run(production, "work-orders", { line_id: lines[line].id, qty, priority, plan_start: today() });
    await run(production, "work-orders/:id/confirm", {}, w.id); await run(production, "work-orders/:id/release", {}, w.id);
    return { ...w, ops: await rows("select id,process from operations where wo_id=$1 order by seq", [w.id], db) };
  };
  const a = await wo(0, 6, 2), b = await wo(1, 40, 3);
  await run(production, "operations/:id/start", { equipment_id: e["SAW-01"] }, a.ops[0].id);
  for (const [m, q] of [["PIPE-80A", 14.4]] as const) await run(production, "operations/:id/materials", { lot_no: lots[m].no, qty: q }, a.ops[0].id);
  await run(production, "operations/:id/results", { good: 6 }, a.ops[0].id);
  await run(production, "operations/:id/start", {}, a.ops[1].id);
  for (const [m, q] of [["ELB-80A", 12], ["FLG-80A", 12]] as const) await run(production, "operations/:id/materials", { lot_no: lots[m].no, qty: q }, a.ops[1].id);
  await run(production, "operations/:id/results", { good: 4 }, a.ops[1].id);
  await run(production, "operations/:id/start", { equipment_id: e["SAW-02"] }, b.ops[0].id);
  await run(production, "operations/:id/results", { good: 22, defect: 1, defect_reason_id: (await one("select id from reasons where kind='defect' and name='치수 불량'", [], db))!.id }, b.ops[0].id);
  await rows("update operations set worker_id=$1 where process='절단'", [u.work1], db);
  await rows("update operations set worker_id=$1,equipment_id=$2 where process='용접' and wo_id=$3", [u.work2, e["WLD-03"], a.id], db);
  await rows("update operations set worker_id=null where process not in('절단','용접')", [], db);
}
