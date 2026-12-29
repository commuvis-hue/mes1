import { cookies } from "next/headers";
import { checkPw, COOKIE, getUser, hashPw, openSession } from "@/lib/auth";
import { type Ctx, Fail, type Routes } from "@/lib/core";
import { hasDb, one, rows, tx } from "@/lib/db";
import { toFail } from "@/lib/errors";
import { master } from "@/lib/modules/master";
import { order } from "@/lib/modules/order";
import { production } from "@/lib/modules/production";
import { stock } from "@/lib/modules/stock";

const routes: Routes = { ...order, ...production, ...stock, ...master };
const reply = (body: object, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

function sameSite(req: Request) {
  const o = req.headers.get("origin");
  try { return !!o && new URL(o).host === (req.headers.get("x-forwarded-host") ?? req.headers.get("host")); } catch { return false; }
}
async function login(b: any) {
  const u = await one("select *,locked_until>now() locked from users where login=lower($1) and active", [String(b.login ?? "").trim()]);
  const ok = await checkPw(String(b.password ?? "").slice(0, 200), u?.pw_hash ?? null);
  if (u?.locked) throw new Fail("여러 번 틀려 10분 동안 잠겼습니다. 급하면 관리자에게 비밀번호 재설정을 요청하세요", 429);
  if (!u || !ok) {
    if (u) await rows("update users set fails=case when fails>=4 then 0 else fails+1 end,locked_until=case when fails>=4 then now()+interval '10 minutes' end where id=$1", [u.id]);
    throw new Fail("아이디나 비밀번호가 맞지 않습니다", 401);
  }
  await rows("update users set fails=0,locked_until=null where id=$1", [u.id]);
  await openSession(u.id, u.token_version);
  return { go: u.role === "worker" ? "/shop" : "/" };
}

export async function POST(req: Request, { params }: { params: Promise<{ path: string[] }> }) {
  try {
    if (!hasDb) throw new Fail("데이터베이스가 연결되지 않았습니다", 503);
    if (!sameSite(req) || !req.headers.get("content-type")?.startsWith("application/json")) throw new Fail("허용되지 않은 요청입니다", 403);
    const { path } = await params;
    const raw = await req.text();
    if (raw.length > 1_000_000) throw new Fail("보낸 내용이 너무 큽니다", 413);
    let b: any;
    try { b = JSON.parse(raw || "{}"); } catch { throw new Fail("요청 형식이 잘못되었습니다"); }
    if (!b || typeof b !== "object" || Array.isArray(b)) throw new Fail("요청 형식이 잘못되었습니다");
    const full = path.join("/");
    if (full === "auth/login") return reply(await login(b));
    if (full === "auth/logout") { (await cookies()).delete(COOKIE); return reply({ go: "/login" }); }

    const user = await getUser();
    if (!user) throw new Fail("다시 로그인하세요", 401);
    if (full === "auth/password") {
      const u = (await one("select pw_hash from users where id=$1", [user.id]))!;
      if (!(await checkPw(String(b.current ?? ""), u.pw_hash))) throw new Fail("현재 비밀번호가 맞지 않습니다");
      const pw = String(b.password ?? ""), min = user.role === "worker" ? 6 : 10;
      if (pw.length < min || pw.length > 100) throw new Fail(`새 비밀번호는 ${min}자 이상이어야 합니다`);
      const r = (await one("update users set pw_hash=$2,token_version=token_version+1 where id=$1 returning token_version", [user.id, await hashPw(pw)]))!;
      await openSession(user.id, r.token_version);
      return reply({ message: "비밀번호를 바꿨습니다" });
    }

    const id = Number(path.find((p) => /^\d{1,9}$/.test(p)) ?? 0);
    const key = path.map((p) => (/^\d{1,9}$/.test(p) ? ":id" : p)).join("/");
    const route = Object.hasOwn(routes, key) ? routes[key] : undefined;
    if (!route) throw new Fail("없는 기능입니다", 404);
    if (user.role !== "admin" && !route[0].includes(user.role)) throw new Fail("이 작업을 할 권한이 없습니다", 403);
    const rid = String(b.requestId ?? "");
    if (!/^[\w-]{16,64}$/.test(rid)) throw new Fail("요청 번호가 없습니다");
    delete b.requestId;

    // 업무 기록, 재고, 변경 이력을 한 트랜잭션으로 저장. 같은 요청 번호는 한 번만 처리
    const out = await tx(async (db) => {
      const fresh = await one("insert into idempotency(request_id,user_id,path) values($1,$2,$3) on conflict do nothing returning 1", [rid, user.id, full], db);
      if (!fresh) {
        const old = (await one("select * from idempotency where request_id=$1", [rid], db))!;
        if (old.user_id !== user.id || old.path !== full) throw new Fail("요청 번호가 겹칩니다. 새로고침한 뒤 다시 시도하세요", 409);
        return { ...old.response, repeated: true };
      }
      const c: Ctx = { db, user, id, b, log: {} };
      const res = (await route[1](c)) ?? {};
      const { password: _p, ...safe } = b;
      const json = (v: unknown) => (v == null ? null : JSON.stringify(v));
      await rows("insert into audit_log(user_id,action,target,before,after,reason) values($1,$2,$3,$4,$5,$6)", [user.id, key, c.log.target ?? (id ? String(id) : null), json(c.log.before), json(c.log.after ?? safe), c.log.reason ?? null], db);
      const { secret: _s, ...keep } = res;
      await rows("update idempotency set response=$2 where request_id=$1", [rid, JSON.stringify(keep)], db);
      return res;
    });
    return reply(out);
  } catch (e) {
    const f = toFail(e);
    return reply({ error: f.message }, f.status);
  }
}
