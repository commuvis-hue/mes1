import { one, rows, type Db, type Row, TODAY } from "./db";
import type { User } from "./auth";
import type { Role } from "./labels";

export class Fail extends Error {
  constructor(message: string, public status = 400) { super(message); }
}
export type Ctx = { db: Db; user: User; id: number; b: Row; /** 변경 이력에 남길 값 */ log: { target?: string; before?: unknown; after?: unknown; reason?: string } };
export type Handler = (c: Ctx) => Promise<Row | void>;
export type Routes = Record<string, [Role[], Handler]>;

export const is = (u: User, ...r: Role[]) => u.role === "admin" || r.includes(u.role);
export function int(v: unknown, name: string, min = 0, max = 1_000_000) {
  const x = typeof v === "string" && v.trim() === "" ? NaN : Number(v ?? NaN);
  if (!Number.isInteger(x) || x < min || x > max) throw new Fail(`${name}: ${min} 이상의 정수를 입력하세요`);
  return x;
}
export function dec(v: unknown, name: string, min = 0) {
  const x = typeof v === "string" && v.trim() === "" ? NaN : Number(v ?? NaN);
  if (!Number.isFinite(x) || x < min || x > 1e9) throw new Fail(`${name}: ${min} 이상의 숫자를 입력하세요`);
  return Math.round(x * 1000) / 1000;
}
export function qty(v: unknown, name: string) {
  const x = dec(v, name);
  if (x <= 0) throw new Fail(`${name}: 0보다 커야 합니다`);
  return x;
}
export function text(v: unknown, name: string, max = 200) {
  const s = String(v ?? "").trim();
  if (!s) throw new Fail(`${name}을(를) 입력하세요`);
  if (s.length > max) throw new Fail(`${name}: ${max}자까지 입력할 수 있습니다`);
  return s;
}
export const opt = (v: unknown, max = 500) => String(v ?? "").trim().slice(0, max) || null;
export const ref = (v: unknown) => (v === "" || v == null ? null : int(v, "선택 값", 1, 2 ** 31 - 1));
export function date(v: unknown, name: string) {
  const s = String(v ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s)) || new Date(s).toISOString().slice(0, 10) !== s) throw new Fail(`${name}: 날짜를 확인하세요`);
  return s;
}
export async function must(db: Db, sql: string, params: unknown[], what: string) {
  const r = await one(sql, params, db);
  if (!r) throw new Fail(`${what}을(를) 찾을 수 없습니다`, 404);
  return r;
}
/** SO-270302-001 형식의 번호 */
export async function nextNo(db: Db, prefix: string, pad = 3) {
  const r = (await one(`insert into counters values($1,${TODAY},1) on conflict(prefix,day) do update set n=counters.n+1 returning n,to_char(day,'YYMMDD') d`, [prefix], db))!;
  return `${prefix}-${r.d}-${String(r.n).padStart(pad, "0")}`;
}
export const locId = async (db: Db, code: string) => (await one("select id from locations where code=$1", [code], db))!.id as number;
export async function move(c: Ctx, kind: string, lot: number, loc: number, q: number, refNo: string, memo?: string | null) {
  await rows("insert into inventory_tx(kind,lot_id,location_id,qty,ref,memo,user_id) values($1,$2,$3,$4,$5,$6,$7)", [kind, lot, loc, q, refNo, memo ?? null, c.user.id], c.db);
}
/** LOT를 잠그고 해당 위치의 수량이 충분한지 확인 */
export async function lockLot(c: Ctx, by: { id?: number | null; no?: string | null }) {
  const lot = by.id ? await one("select * from lots where id=$1 for update", [by.id], c.db) : await one("select * from lots where upper(no)=upper($1) for update", [by.no ?? ""], c.db);
  if (!lot) throw new Fail(`LOT ${by.no ?? ""}을(를) 찾을 수 없습니다`, 404);
  return lot;
}
export const lotAt = async (db: Db, lot: number, loc: number) => Number((await one("select coalesce(sum(qty),0) q from inventory_tx where lot_id=$1 and location_id=$2", [lot, loc], db))!.q);
