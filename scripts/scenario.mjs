// 기획서 '테스트와 인수 기준'의 시나리오를 실제 서버와 DB에서 확인합니다.
// 기록이 남으므로 내 컴퓨터의 빈 시험용 DB에서만 돌립니다. BASE_URL, ADMIN_PASSWORD 필요
import { randomUUID } from "node:crypto";
import pg from "pg";
const BASE = process.env.BASE_URL ?? "http://localhost:3000", PW = "sample-pass-77";
if (!["localhost", "127.0.0.1"].includes(new URL(BASE).hostname)) { console.error("내 컴퓨터의 시험용 서버에서만 돌릴 수 있습니다"); process.exit(1); }
const db = new pg.Client({ connectionString: process.env.DATABASE_URL }); await db.connect();
const q = async (s, p) => (await db.query(s, p)).rows;
let fail = 0;
const ok = (name, cond, more = "") => { console.log(`${cond ? "통과" : "실패"}  ${name}${cond ? "" : `  ${JSON.stringify(more)}`}`); if (!cond) fail++; };
const head = (cookie = "") => ({ "Content-Type": "application/json", Origin: BASE, Cookie: cookie });
async function login(login, password = PW) { const r = await fetch(`${BASE}/api/auth/login`, { method: "POST", headers: head(), body: JSON.stringify({ login, password }) }); return { status: r.status, cookie: r.headers.get("set-cookie")?.split(";")[0] }; }
const as = (cookie) => async (path, body = {}, requestId = randomUUID()) => { const r = await fetch(`${BASE}/api/${path}`, { method: "POST", headers: head(cookie), body: JSON.stringify({ ...body, requestId }) }); return { s: r.status, ...(await r.json()) }; };
const admin = as((await login("admin", process.env.ADMIN_PASSWORD)).cookie);
if (!(await q("select 1 from items limit 1")).length) { const r = await admin("system/sample", { password: PW }); ok("예시 데이터", r.s === 200, r); }
const U = {}; for (const k of ["sales1", "plan1", "lead1", "work1", "work2", "qc1", "store1"]) U[k] = as((await login(k)).cookie);
const id = async (t, code) => (await q(`select id from ${t} where code=$1`, [code]))[0].id;
const reason = async (n) => (await q("select id from reasons where name=$1", [n]))[0].id;
const sp = await id("items", "SP-80A"), cust = await id("partners", "C001"), today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10), later = new Date(Date.now() + 9 * 864e5).toISOString().slice(0, 10);
const eq = { 절단: await id("equipment", "SAW-02"), 용접: await id("equipment", "WLD-05") };

async function make(qty) {
  const o = await U.sales1("orders", { partner_id: cust, order_date: today, lines: [{ item_id: sp, qty, due_date: later }] });
  const line = (await q("select id from sales_order_lines where order_id=$1", [o.id]))[0].id;
  const w = await U.plan1("work-orders", { line_id: line, qty });
  await U.plan1(`work-orders/${w.id}/confirm`); await U.lead1(`work-orders/${w.id}/release`);
  return { order: o, line, w, ops: Object.fromEntries((await q("select id,process from operations where wo_id=$1", [w.id])).map((x) => [x.process, x.id])) };
}
const status = async (w) => (await q("select status from work_orders where id=$1", [w]))[0].status;
const avail = async (op) => (await q("select avail from op_qty where op_id=$1", [op]))[0].avail;
const specs = await q("select id from inspection_specs where item_id=$1 order by id", [sp]);
const good = { [specs[0].id]: 2000.5, [specs[1].id]: 0.6 };
const run = async (o, p, body, who = "lead1") => { await U[who](`operations/${o.ops[p]}/start`, { equipment_id: eq[p] }); return U[who](`operations/${o.ops[p]}/results`, p === "검사" ? { measured: good, ...body } : body); };

// 다른 예시 작업이 설비를 쓰고 있지 않게 잠시 멈춤
for (const x of await q("select id from operations where status='running'")) await U.lead1(`operations/${x.id}/pause`, { reason_id: await reason("교대·휴식") });

const a = await make(6);
ok("더 지시할 수 없는 수량을 막음", (await U.plan1("work-orders", { line_id: a.line, qty: 1 })).s === 400);
ok("앞 공정이 없으면 시작을 막음", (await U.lead1(`operations/${a.ops.취부}/start`)).s === 400);
const lots = Object.fromEntries((await q("select l.id,l.no,i.code from lots l join items i on i.id=l.item_id where l.quality='pass' and i.kind='material' order by l.id desc")).map((l) => [l.code, l]));
await U.lead1(`operations/${a.ops.절단}/start`, { equipment_id: eq.절단 });
const b0 = await make(2);
ok("한 설비로 두 작업을 동시에 못 함", (await U.lead1(`operations/${b0.ops.절단}/start`, { equipment_id: eq.절단 })).s === 409);
ok("자재 투입", (await U.lead1(`operations/${a.ops.절단}/materials`, { lot_no: lots["PIPE-80A"].no, qty: 14.4 })).s === 200);
ok("현장에 없는 수량은 투입 못 함", (await U.lead1(`operations/${a.ops.절단}/materials`, { lot_no: lots["PIPE-80A"].no, qty: 9999 })).s === 400);
ok("BOM에 없는 자재는 품질 승인 없이 투입 못 함", (await U.lead1(`operations/${a.ops.절단}/materials`, { lot_no: lots["PL-9T"].no, qty: 1 })).s === 400);
const hold = (await q("select no from lots where quality='hold' limit 1"))[0]; if (hold) ok("검사 전 LOT는 투입 못 함", (await U.lead1(`operations/${a.ops.절단}/materials`, { lot_no: hold.no, qty: 1 })).s === 400);

const rid = randomUUID();
const two = await Promise.all([1, 2, 3].map(() => U.lead1(`operations/${a.ops.절단}/results`, { good: 1 }, rid)));
ok("같은 요청 3번 동시 전송에 1개만 집계", two.every((r) => r.s === 200) && (await avail(a.ops.절단)) === 5, two);
const race = await Promise.all([1, 2, 3].map(() => U.lead1(`operations/${a.ops.절단}/results`, { good: 3 })));
ok("동시에 3개씩 3명이 입력해도 남은 수량을 넘지 않음", race.filter((r) => r.s === 200).length === 1 && (await avail(a.ops.절단)) === 2, race);
ok("계획보다 많은 입력을 막음", (await U.lead1(`operations/${a.ops.절단}/results`, { good: 3 })).s === 400);
await U.lead1(`operations/${a.ops.절단}/results`, { good: 2 });
await run(a, "취부", { good: 6 });
await run(a, "용접", { good: 4 });
ok("부분 완료: 용접한 4개만 검사로 넘어감", (await avail(a.ops.검사)) === 4 && (await avail(a.ops.용접)) === 2);
ok("작업자는 검사 공정을 입력 못 함", (await U.work2(`operations/${a.ops.검사}/start`)).s === 403);
await U.lead1(`operations/${a.ops.용접}/results`, { good: 2 });
await U.qc1(`operations/${a.ops.검사}/start`);
ok("기준을 벗어난 값으로 양품 등록을 막음", (await U.qc1(`operations/${a.ops.검사}/results`, { good: 1, measured: { ...good, [specs[0].id]: 2100 } })).s === 400);
await U.qc1(`operations/${a.ops.검사}/results`, { good: 4, measured: good });
const bad = { ...good, [specs[0].id]: 2010 };
await U.qc1(`operations/${a.ops.검사}/results`, { defect: 2, defect_reason_id: await reason("용접 불량"), measured: bad });
const nc = (await q("select id from nonconformities where wo_id=$1", [a.w.id]))[0].id;
ok("불량이 남아 있으면 완료되지 않음", (await status(a.w.id)) === "running", await status(a.w.id));
await U.qc1(`nonconformities/${nc}/decide`, { kind: "rework", qty: 1, target_op_id: a.ops.용접 });
ok("재작업 1개가 용접으로 돌아감", (await avail(a.ops.용접)) === 1);
await run(a, "용접", { good: 1 }); await run(a, "검사", { good: 1 }, "qc1");
const dec = await U.qc1(`nonconformities/${nc}/decide`, { kind: "scrap", qty: 1, replace: "yes" });
ok("폐기 1개만큼 보충 지시 생성", dec.s === 200 && /WO-/.test(dec.message), dec);
ok("재작업 뒤에도 원래 불량 기록이 남음", (await q("select sum(r.defect)::int d from production_results r join operations o on o.id=r.op_id where o.wo_id=$1", [a.w.id]))[0].d === 2);
ok("불량 처리가 끝나면 작업지시 완료", (await status(a.w.id)) === "done", await status(a.w.id));
const r2 = (await q("select w.id from work_orders w where parent_id=$1", [a.w.id]))[0];
await U.plan1(`work-orders/${r2.id}/confirm`); await U.plan1(`work-orders/${r2.id}/release`);
const c = { ops: Object.fromEntries((await q("select id,process from operations where wo_id=$1", [r2.id])).map((x) => [x.process, x.id])) };
for (const p of ["절단", "취부", "용접"]) await run(c, p, { good: 1 }); await run(c, "검사", { good: 1 }, "qc1");
const L = await q("select l.id,l.no from lots l where wo_id=any($1::int[]) order by id", [[a.w.id, r2.id]]);
ok("일부 출하 5개", (await U.store1("shipments", { line_id: a.line, lot_id: L[0].id, qty: 5 })).s === 200);
ok("재고보다 많은 출하를 막음", (await U.store1("shipments", { line_id: a.line, lot_id: L[0].id, qty: 1 })).s === 400);
const lastRes = (await q("select r.id from production_results r where op_id=$1 and good>0 order by id desc limit 1", [a.ops.검사]))[0].id;
ok("출하한 제품의 실적 정정을 막음", (await U.lead1(`results/${lastRes}/reverse`, { reason: "시험" })).s === 400);
ok("남은 1개 출하", (await U.store1("shipments", { line_id: a.line, lot_id: L[1].id, qty: 1 })).s === 200);
ok("주문 6개 전부 출하", (await q("select sum(qty)::int q from shipment_lines where line_id=$1", [a.line]))[0].q === 6);
ok("다른 주문에 이 LOT를 출하 못 함", (await U.store1("shipments", { line_id: b0.line, lot_id: L[0].id, qty: 1 })).s === 400);
const cookie = (await login("plan1")).cookie, t0 = Date.now(), tr = await (await fetch(`${BASE}/trace?q=${lots["PIPE-80A"].no}`, { headers: { Cookie: cookie } })).text();
ok("자재 LOT로 납품처와 작업지시를 찾음", tr.includes(a.w.no) && tr.includes("예시중공업") && Date.now() - t0 < 60000);

// 정정
await U.lead1(`operations/${b0.ops.절단}/start`, { equipment_id: eq.절단 }); await U.lead1(`operations/${b0.ops.절단}/results`, { good: 2 }); await run(b0, "취부", { good: 1 });
const cut = (await q("select id from production_results where op_id=$1", [b0.ops.절단]))[0].id, fit = (await q("select id from production_results where op_id=$1", [b0.ops.취부]))[0].id;
ok("다음 공정에서 쓴 수량은 정정 못 함", (await U.lead1(`results/${cut}/reverse`, { reason: "시험" })).s === 400);
ok("작업자는 실적 정정 권한 없음", (await U.work1(`results/${fit}/reverse`, { reason: "시험" })).s === 403);
ok("뒤 공정부터 정정하면 성공", (await U.lead1(`results/${fit}/reverse`, { reason: "시험" })).s === 200 && (await U.lead1(`results/${cut}/reverse`, { reason: "시험" })).s === 200 && (await avail(b0.ops.절단)) === 2);
ok("같은 실적을 두 번 정정 못 함", (await U.lead1(`results/${cut}/reverse`, { reason: "시험" })).s === 400);
// 도면 변경
const item = (await q("select * from items where id=$1", [sp]))[0], rev = item.drawing_rev === "B" ? "C" : "B";
await U.plan1(`items/${sp}/update`, { ...item, drawing_rev: rev, active: "yes" });
ok("도면이 바뀌면 작업을 막음", (await U.lead1(`operations/${b0.ops.절단}/start`, { equipment_id: eq.절단 })).s === 409);
await U.lead1(`work-orders/${b0.w.id}/ack-drawing`, { rev });
ok("도면 확인 뒤에는 시작됨", (await U.lead1(`operations/${b0.ops.절단}/start`, { equipment_id: eq.절단 })).s === 200);
const v = (await q("select version from work_orders where id=$1", [b0.w.id]))[0].version;
const w1 = await U.plan1(`work-orders/${b0.w.id}/update`, { version: v, qty: 2, priority: 1 }), w2 = await U.plan1(`work-orders/${b0.w.id}/update`, { version: v, qty: 2, priority: 9 });
ok("먼저 바꾼 사람이 있으면 저장을 막음", w1.s === 200 && w2.s === 409);
// 재고 원장
let locked = 0; for (const t of ["inventory_tx", "production_results", "audit_log", "material_consumption"]) await db.query(`delete from ${t}`).catch(() => locked++);
ok("재고·실적·변경 기록은 지울 수 없음", locked === 4);
ok("음수 재고 없음", !(await q("select 1 from stock where qty<0")).length);
const pipe = lots["ELB-80A"], wh = (await q("select coalesce(sum(qty),0)::float q from inventory_tx t join locations c on c.id=t.location_id where lot_id=$1 and c.code='WH'", [pipe.id]))[0].q;
const iss = await Promise.all([1, 2, 3].map(() => U.store1(`lots/${pipe.id}/issue`, { qty: wh })));
ok("동시 불출에도 재고가 음수가 되지 않음", iss.filter((r) => r.s === 200).length === 1, iss);
// 권한과 보안
ok("영업은 작업지시를 만들 수 없음", (await U.sales1("work-orders", { item_id: sp, qty: 1 })).s === 403);
ok("관리자만 사용자를 만듦", (await U.plan1("users", { login: "x", name: "x", role: "admin", password: "aaaaaaaaaaaa" })).s === 403);
ok("로그인하지 않으면 거절", (await as("")("orders", {})).s === 401);
ok("위조한 로그인 값 거절", (await as("mes_session=1.1.99999999999999.abcd")("orders", {})).s === 401);
const evil = await fetch(`${BASE}/api/auth/logout`, { method: "POST", headers: { ...head(), Origin: "https://evil.example" }, body: "{}" }); ok("다른 사이트에서 온 요청 거절", evil.status === 403);
ok("작업자는 사무실 화면 대신 현장 화면으로", (await fetch(`${BASE}/orders`, { redirect: "manual", headers: { Cookie: (await login("work1")).cookie } })).headers.get("location") === "/shop");
// 설비 수신
const key = (await admin("system/ingest-key")).secret, send = async (b, k = key) => { const r = await fetch(`${BASE}/api/ingest`, { method: "POST", headers: { Authorization: `Bearer ${k}` }, body: JSON.stringify(b) }); return { s: r.status, ...(await r.json()) }; };
const ev = (state, ago, eventId = randomUUID()) => ({ eventId, equipment: "WLD-07", state, measuredAt: new Date(Date.now() - ago * 1000).toISOString() });
const e1 = ev("RUN", 600), e2 = ev("STOP", 300);
const g1 = await send([e1, e2, { ...ev("RUN", 1), equipment: "없는설비" }]), g2 = await send([e1, e2]);
ok("설비 신호 저장, 중복 제외, 미등록 거절", g1.saved === 2 && g1.rejected.length === 1 && g2.duplicate === 2 && g2.saved === 0, [g1, g2]);
await send(ev("RUN", 450));
ok("늦게 온 신호가 현재 상태를 되돌리지 않음", (await q("select state from equipment_states s join equipment e on e.id=s.equipment_id where e.code='WLD-07' and ended_at is null"))[0].state === "STOP");
ok("잘못된 키 거절", (await send([e1], "bad")).s === 401);
ok("감사 기록에 비밀번호가 없음", !(await q("select 1 from audit_log where after::text like '%'||$1||'%'", [PW])).length);
await db.end(); console.log(fail ? `\n${fail}건 실패` : "\n모두 통과"); process.exit(fail ? 1 : 0);
