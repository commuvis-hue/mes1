import { randomBytes, createHash } from "node:crypto";
import { one, rows } from "../db";
import { type Ctx, dec, Fail, must, opt, ref, type Routes, text } from "../core";
import { hashPw } from "../auth";
import { roleName } from "../labels";
import { loadSample } from "../sample";

const pick = (v: unknown, list: string[], name: string) => { if (!list.includes(String(v))) throw new Fail(`${name}을(를) 선택하세요`); return String(v); };
const bool = (v: unknown) => v !== false && v !== "no";

async function saveItem(c: Ctx, id: number | null, b: any) {
  const v = [text(b.code, "품번", 60).toUpperCase(), text(b.name, "품명"), opt(b.spec), text(b.unit || "EA", "단위", 10), pick(b.kind, ["product", "material"], "구분"), opt(b.drawing_no, 60), opt(b.drawing_rev, 20), dec(b.safety_stock || 0, "안전재고"), bool(b.active)];
  if (!id) return one("insert into items(code,name,spec,unit,kind,drawing_no,drawing_rev,safety_stock,active) values($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id", v, c.db);
  const old = await must(c.db, "select * from items where id=$1 for update", [id], "품목");
  if (old.kind !== v[4] && (await one("select 1 from lots where item_id=$1 union all select 1 from work_orders where item_id=$1 union all select 1 from bom_lines where material_id=$1 limit 1", [id], c.db))) throw new Fail("이미 사용한 품목은 구분을 바꿀 수 없습니다");
  await rows("update items set code=$1,name=$2,spec=$3,unit=$4,kind=$5,drawing_no=$6,drawing_rev=$7,safety_stock=$8,active=$9 where id=$10", [...v, id], c.db);
  c.log.before = old;
}
async function newVersion(c: Ctx, table: string, item: number) {
  await must(c.db, "select 1 from items where id=$1 and kind='product' for update", [item], "제품");
  await rows(`update ${table} set active=false where item_id=$1 and active`, [item], c.db);
  return (await one(`insert into ${table}(item_id,version) select $1,coalesce(max(version),0)+1 from ${table} where item_id=$1 returning id`, [item], c.db))!.id;
}
const checkPwLength = (pw: string, role: string) => {
  const min = role === "worker" ? 6 : 10;
  if (pw.length < min) throw new Fail(`비밀번호는 ${min}자 이상이어야 합니다`);
  if (pw.length > 100 || /^(.)\1+$/.test(pw) || "01234567890".includes(pw)) throw new Fail("추측하기 쉬운 비밀번호입니다");
  return pw;
};

export const master: Routes = {
  "items": [["planner"], async (c) => { await saveItem(c, null, c.b); c.log.target = String(c.b.code); }],
  "items/:id/update": [["planner"], async (c) => { await saveItem(c, c.id, c.b); c.log.target = String(c.b.code); }],
  "items/import": [["planner"], async (c) => {
    if (!Array.isArray(c.b.rows) || !c.b.rows.length) throw new Fail("등록할 줄이 없습니다");
    if (c.b.rows.length > 1000) throw new Fail("한 번에 1,000줄까지 등록할 수 있습니다");
    let add = 0, upd = 0;
    for (const [i, r] of c.b.rows.entries()) {
      try {
        const old = await one("select id from items where code=$1", [String(r.code ?? "").trim().toUpperCase()], c.db);
        await saveItem(c, old?.id ?? null, r);
        old ? upd++ : add++;
      } catch (e) { if (e instanceof Fail) throw new Fail(`${i + 2}번째 줄 - ${e.message}`); throw e; }
    }
    c.log = { target: "품목 일괄 등록", after: { add, upd } };
    return { message: `새로 ${add}개, 수정 ${upd}개를 저장했습니다` };
  }],
  "items/:id/bom": [["planner"], async (c) => {
    const ls = c.b.lines;
    if (!Array.isArray(ls) || !ls.length) throw new Fail("자재를 한 줄 이상 입력하세요");
    if (new Set(ls.map((l: any) => String(l.material_id))).size !== ls.length) throw new Fail("같은 자재가 두 번 들어 있습니다");
    const id = await newVersion(c, "bom_versions", c.id);
    for (const l of ls) {
      const m = await must(c.db, "select id from items where id=$1 and kind='material'", [ref(l.material_id)], "자재");
      const q = dec(l.qty, "소요량"); if (q <= 0) throw new Fail("소요량은 0보다 커야 합니다");
      await rows("insert into bom_lines values($1,$2,$3)", [id, m.id, q], c.db);
    }
    c.log.target = `BOM 품목 ${c.id}`;
  }],
  "items/:id/routing": [["planner"], async (c) => {
    const ls = c.b.lines;
    if (!Array.isArray(ls) || !ls.length) throw new Fail("공정을 한 줄 이상 입력하세요");
    const id = await newVersion(c, "routing_versions", c.id);
    for (const [i, l] of ls.entries()) await rows("insert into routing_steps values($1,$2,$3,$4,$5)", [id, (i + 1) * 10, text(l.process, "공정명", 30), dec(l.std_minutes || 0, "기준 시간"), l.is_inspection === true || l.is_inspection === "yes"], c.db);
    c.log.target = `공정 순서 품목 ${c.id}`;
  }],
  "items/:id/specs": [["planner", "quality"], async (c) => {
    await must(c.db, "select 1 from items where id=$1 for update", [c.id], "품목");
    c.log = { target: `검사 기준 품목 ${c.id}`, before: await rows("select name,unit,lower,upper from inspection_specs where item_id=$1", [c.id], c.db), after: c.b.lines };
    await rows("delete from inspection_specs where item_id=$1", [c.id], c.db);
    const f = (v: unknown, nm: string) => { if (v === "" || v == null) return null; const x = Number(v); if (!Number.isFinite(x)) throw new Fail(`${nm}: 숫자를 입력하세요`); return x; };
    for (const l of c.b.lines ?? []) {
      const lo = f(l.lower, "하한"), up = f(l.upper, "상한");
      if (lo != null && up != null && lo > up) throw new Fail(`${l.name}: 하한이 상한보다 큽니다`);
      await rows("insert into inspection_specs(item_id,name,unit,lower,upper) values($1,$2,$3,$4,$5)", [c.id, text(l.name, "검사 항목", 60), opt(l.unit, 10), lo, up], c.db);
    }
  }],
  "partners": [["planner", "sales"], async (c) => { await rows("insert into partners(code,name,kind,contact) values($1,$2,$3,$4)", [text(c.b.code, "코드", 40), text(c.b.name, "이름"), pick(c.b.kind, ["customer", "supplier"], "구분"), opt(c.b.contact)], c.db); }],
  "partners/:id/update": [["planner", "sales"], async (c) => {
    c.log.before = await must(c.db, "select * from partners where id=$1 for update", [c.id], "거래처");
    await rows("update partners set code=$2,name=$3,contact=$4,active=$5 where id=$1", [c.id, text(c.b.code, "코드", 40), text(c.b.name, "이름"), opt(c.b.contact), bool(c.b.active)], c.db);
  }],
  "equipment": [["planner"], async (c) => { await rows("insert into equipment(code,name,process) values($1,$2,$3)", [text(c.b.code, "설비번호", 40).toUpperCase(), text(c.b.name, "이름"), text(c.b.process, "공정", 30)], c.db); }],
  "equipment/:id/update": [["planner"], async (c) => {
    c.log.before = await must(c.db, "select * from equipment where id=$1 for update", [c.id], "설비");
    await rows("update equipment set code=$2,name=$3,process=$4,active=$5 where id=$1", [c.id, text(c.b.code, "설비번호", 40).toUpperCase(), text(c.b.name, "이름"), text(c.b.process, "공정", 30), bool(c.b.active)], c.db);
  }],
  "reasons": [["planner", "quality"], async (c) => { await rows("insert into reasons(kind,name) values($1,$2)", [pick(c.b.kind, ["defect", "pause"], "구분"), text(c.b.name, "사유", 40)], c.db); }],
  "reasons/:id/update": [["planner", "quality"], async (c) => { await rows("update reasons set name=$2,active=$3 where id=$1", [c.id, text(c.b.name, "사유", 40), bool(c.b.active)], c.db); }],
  "users": [[], async (c) => {
    const role = pick(c.b.role, Object.keys(roleName), "역할");
    await rows("insert into users(login,name,role,pw_hash) values(lower($1),$2,$3,$4)", [text(c.b.login, "아이디", 40), text(c.b.name, "이름", 40), role, await hashPw(checkPwLength(String(c.b.password ?? ""), role))], c.db);
    c.log.target = String(c.b.login);
  }],
  "users/:id/update": [[], async (c) => {
    const u = await must(c.db, "select * from users where id=$1 for update", [c.id], "사용자");
    const role = pick(c.b.role, Object.keys(roleName), "역할"), active = bool(c.b.active), pw = String(c.b.password ?? "");
    if (u.id === c.user.id && (!active || role !== "admin")) throw new Fail("자신의 관리자 권한은 스스로 없앨 수 없습니다");
    if (!pw && u.role === "worker" && role !== "worker") throw new Fail("역할을 올릴 때는 새 비밀번호(10자 이상)를 함께 정하세요");
    const hash = pw ? await hashPw(checkPwLength(pw, role)) : u.pw_hash;
    // 비밀번호, 역할, 사용 여부가 바뀌면 기존 로그인을 모두 끊음
    const bump = pw || role !== u.role || active !== u.active ? 1 : 0;
    await rows("update users set name=$2,role=$3,active=$4,pw_hash=$5,token_version=token_version+$6,fails=0,locked_until=null where id=$1", [u.id, text(c.b.name, "이름", 40), role, active, hash, bump], c.db);
    c.log = { target: u.login, before: { name: u.name, role: u.role, active: u.active }, after: { name: c.b.name, role, active, password_changed: !!pw } };
  }],
  "system/ingest-key": [[], async (c) => {
    const key = `mes_${randomBytes(24).toString("base64url")}`;
    await rows("insert into settings values('ingest_key',$1) on conflict(key) do update set value=excluded.value", [createHash("sha256").update(key).digest("hex")], c.db);
    c.log.target = "설비 연결 키";
    return { secret: key };
  }],
  "system/sample": [[], async (c) => {
    const pw = checkPwLength(String(c.b.password ?? ""), "sales");
    await loadSample(c, await hashPw(pw));
    c.log.target = "예시 데이터";
    return { message: "예시 데이터를 넣었습니다" };
  }],
};
