import { one, rows, TODAY } from "../db";
import { date, Fail, int, lockLot, locId, lotAt, move, must, nextNo, opt, ref, type Routes, text } from "../core";

export const order: Routes = {
  "orders": [["sales"], async (c) => {
    const { db, b } = c;
    if (!Array.isArray(b.lines) || !b.lines.length) throw new Fail("품목을 한 줄 이상 입력하세요");
    const no = await nextNo(db, "SO");
    const od = date(b.order_date, "수주일");
    const p = await must(db, "select id from partners where id=$1 and kind='customer' and active", [ref(b.partner_id)], "거래처");
    const o = (await one("insert into sales_orders(no,partner_id,order_date,memo,created_by) values($1,$2,$3,$4,$5) returning id", [no, p.id, od, opt(b.memo), c.user.id], db))!;
    for (const l of b.lines) await addLine(c.db, o.id, l, od);
    c.log.target = no;
    return { id: o.id, no, go: `/orders/${o.id}` };
  }],
  "orders/:id/lines": [["sales"], async (c) => {
    const o = await must(c.db, "select * from sales_orders where id=$1 for update", [c.id], "수주");
    if (o.cancelled_at) throw new Fail("취소된 수주입니다");
    await addLine(c.db, o.id, c.b, o.order_date);
    c.log.target = o.no;
  }],
  "order-lines/:id/update": [["sales"], async (c) => {
    const l = await must(c.db, "select l.*,o.no,o.order_date,o.cancelled_at from sales_order_lines l join sales_orders o on o.id=l.order_id where l.id=$1 for update of l", [c.id], "수주 품목");
    if (l.cancelled_at) throw new Fail("취소된 수주입니다");
    const q = int(c.b.qty, "수량", 1), d = date(c.b.due_date, "납기");
    if (d < l.order_date) throw new Fail("납기가 수주일보다 빠릅니다");
    const used = (await one("select greatest(coalesce((select sum(qty) from work_orders where line_id=$1 and parent_id is null and status<>'cancelled'),0),coalesce((select sum(qty) from shipment_lines where line_id=$1),0)) q", [c.id], c.db))!.q;
    if (q < used) throw new Fail(`이미 작업지시하거나 출하한 수량(${used})보다 적게 줄일 수 없습니다`);
    await rows("update sales_order_lines set qty=$2,due_date=$3 where id=$1", [c.id, q, d], c.db);
    c.log = { target: l.no, before: { qty: l.qty, due_date: l.due_date }, after: { qty: q, due_date: d }, reason: opt(c.b.reason) ?? undefined };
  }],
  "orders/:id/cancel": [["sales"], async (c) => {
    const o = await must(c.db, "select * from sales_orders where id=$1 for update", [c.id], "수주");
    if (o.cancelled_at) throw new Fail("이미 취소된 수주입니다");
    await rows("select id from sales_order_lines where order_id=$1 for update", [c.id], c.db);
    if (await one("select 1 from work_orders w join sales_order_lines l on l.id=w.line_id where l.order_id=$1 and w.status<>'cancelled'", [c.id], c.db)) throw new Fail("작업지시가 있는 수주입니다. 작업지시를 먼저 취소하세요");
    if (await one("select 1 from shipments where order_id=$1", [c.id], c.db)) throw new Fail("이미 출하한 수주는 취소할 수 없습니다");
    await rows("update sales_orders set cancelled_at=now() where id=$1", [c.id], c.db);
    c.log = { target: o.no, reason: text(c.b.reason, "취소 사유") };
  }],
  "shipments": [["store"], async (c) => {
    const { db, b } = c;
    const l = await must(db, "select l.*,o.no,o.cancelled_at,i.name item,i.id item_id from sales_order_lines l join sales_orders o on o.id=l.order_id join items i on i.id=l.item_id where l.id=$1 for update of l", [ref(b.line_id)], "수주 품목");
    if (l.cancelled_at) throw new Fail("취소된 수주입니다");
    const q = int(b.qty, "출하 수량", 1);
    const lot = await lockLot(c, { id: ref(b.lot_id) });
    if (lot.item_id !== l.item_id) throw new Fail("수주 품목과 LOT의 품목이 다릅니다");
    if (lot.quality !== "pass") throw new Fail("검사에 합격한 LOT만 출하할 수 있습니다");
    // 다른 주문용으로 만든 제품은 그 주문에만 출하
    if (lot.wo_id) {
      const w = await one("select w.line_id,o.no from work_orders w left join sales_order_lines l on l.id=w.line_id left join sales_orders o on o.id=l.order_id where w.id=$1", [lot.wo_id], db);
      if (w?.line_id && w.line_id !== l.id) throw new Fail(`이 LOT는 다른 주문(${w.no})용으로 만든 제품입니다`);
    }
    const shipped = (await one("select coalesce(sum(qty),0) q from shipment_lines where line_id=$1", [l.id], db))!.q;
    if (q > l.qty - shipped) throw new Fail(`남은 출하 수량은 ${l.qty - shipped}개입니다`);
    const fg = await locId(db, "FG"), have = await lotAt(db, lot.id, fg);
    if (q > have) throw new Fail(`LOT 재고가 부족합니다. 현재 ${have}개`);
    const no = await nextNo(db, "SH");
    const s = (await one(`insert into shipments(no,order_id,ship_date,memo,user_id) values($1,$2,${TODAY},$3,$4) returning id`, [no, l.order_id, opt(b.memo), c.user.id], db))!;
    await rows("insert into shipment_lines(shipment_id,line_id,lot_id,qty) values($1,$2,$3,$4)", [s.id, l.id, lot.id, q], db);
    await move(c, "ship", lot.id, fg, -q, no);
    c.log.target = no;
    return { id: s.id, no };
  }],
};
async function addLine(db: any, orderId: number, l: any, orderDate: string) {
  const i = await must(db, "select id from items where id=$1 and kind='product' and active", [ref(l.item_id)], "제품");
  const d = date(l.due_date, "납기");
  if (d < orderDate) throw new Fail("납기가 수주일보다 빠릅니다");
  await rows("insert into sales_order_lines(order_id,item_id,qty,due_date) values($1,$2,$3,$4)", [orderId, i.id, int(l.qty, "수량", 1), d], db);
}
