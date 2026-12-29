import { one, rows } from "../db";
import { type Ctx, dec, Fail, lockLot, locId, lotAt, move, must, nextNo, opt, qty as pos, ref, type Routes, text } from "../core";

async function transfer(c: Ctx, from: string, to: string, kind: string) {
  const lot = await lockLot(c, { id: c.id });
  const q = pos(c.b.qty, "수량");
  if (kind === "issue" && lot.quality !== "pass") throw new Fail("수입검사에 합격한 LOT만 불출할 수 있습니다");
  const a = await locId(c.db, from), b = await locId(c.db, to), have = await lotAt(c.db, lot.id, a);
  if (q > have) throw new Fail(`수량이 부족합니다. 현재 ${have}`);
  await move(c, kind, lot.id, a, -q, lot.no);
  await move(c, kind, lot.id, b, q, lot.no);
  c.log = { target: lot.no, after: { qty: q } };
}
export const stock: Routes = {
  "receipts": [["store"], async (c) => {
    const { db, b } = c;
    const i = await must(db, "select id from items where id=$1 and kind='material' and active", [ref(b.item_id)], "자재");
    const p = ref(b.partner_id);
    if (p) await must(db, "select 1 from partners where id=$1 and kind='supplier'", [p], "공급처");
    const cert = opt(b.cert_url);
    if (cert && !/^https?:\/\//.test(cert)) throw new Fail("성적서 링크는 http로 시작해야 합니다");
    const no = await nextNo(db, "L", 4);
    const lot = (await one("insert into lots(no,item_id,partner_id,heat_no,cert_url) values($1,$2,$3,$4,$5) returning id", [no, i.id, p, opt(b.heat_no, 60), cert], db))!;
    await move(c, "receipt", lot.id, await locId(db, "WH"), pos(b.qty, "입고 수량"), no, opt(b.memo));
    c.log.target = no;
    return { id: lot.id, no, message: `${no}로 입고했습니다. 수입검사 뒤에 쓸 수 있습니다` };
  }],
  "lots/:id/inspect": [["quality"], async (c) => {
    const lot = await lockLot(c, { id: c.id });
    const v = c.b.verdict;
    if (v !== "pass" && v !== "fail") throw new Fail("합격과 불합격 중에서 선택하세요");
    if (v === "fail") text(c.b.memo, "불합격 사유");
    await rows("insert into inspections(lot_id,name,verdict,memo,user_id) values($1,$2,$3,$4,$5)", [lot.id, lot.wo_id ? "출하검사" : "수입검사", v, opt(c.b.memo), c.user.id], c.db);
    await rows("update lots set quality=$2 where id=$1", [lot.id, v], c.db);
    c.log = { target: lot.no, before: { quality: lot.quality }, after: { quality: v }, reason: opt(c.b.memo) ?? undefined };
  }],
  "lots/:id/issue": [["store"], (c) => transfer(c, "WH", "FLOOR", "issue")],
  "lots/:id/return": [["store", "leader"], (c) => transfer(c, "FLOOR", "WH", "return")],
  "lots/:id/adjust": [["store"], async (c) => {
    const lot = await lockLot(c, { id: c.id });
    const l = await must(c.db, "select * from locations where id=$1", [ref(c.b.location_id)], "위치");
    const real = dec(c.b.qty, "실제 수량"), have = await lotAt(c.db, lot.id, l.id), reason = text(c.b.reason, "조정 사유");
    if (real === have) throw new Fail("장부 수량과 같습니다");
    await move(c, "adjust", lot.id, l.id, Math.round((real - have) * 1000) / 1000, lot.no, reason);
    c.log = { target: lot.no, before: { qty: have }, after: { qty: real }, reason };
  }],
};
