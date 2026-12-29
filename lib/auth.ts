import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { hasDb, one, rows } from "./db";
import type { Role } from "./labels";

export type User = { id: number; login: string; name: string; role: Role };
export const COOKIE = "mes_session";
const HOURS = 12;

const kdf = (pw: string, salt: string) => new Promise<Buffer>((ok, no) => scrypt(pw, salt, 64, (e, k) => (e ? no(e) : ok(k))));
export async function hashPw(pw: string) {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${(await kdf(pw, salt)).toString("hex")}`;
}
export async function checkPw(pw: string, stored: string | null) {
  const [salt, hash] = (stored ?? `${"0".repeat(32)}:${"0".repeat(128)}`).split(":");
  return timingSafeEqual(await kdf(pw, salt), Buffer.from(hash, "hex")) && !!stored;
}

let secret: string | undefined;
async function getSecret() {
  if (!secret) {
    await rows("insert into settings values('session_secret',$1) on conflict do nothing", [randomBytes(32).toString("hex")]);
    secret = (await one("select value from settings where key='session_secret'"))!.value as string;
  }
  return secret;
}
const sign = async (body: string) => createHmac("sha256", await getSecret()).update(body).digest("base64url");

export async function openSession(id: number, version: number) {
  const body = `${id}.${version}.${Date.now() + HOURS * 3600e3}`;
  (await cookies()).set(COOKIE, `${body}.${await sign(body)}`, { httpOnly: true, sameSite: "lax", secure: !!process.env.VERCEL, path: "/", maxAge: HOURS * 3600 });
}
export const getUser = cache(async (): Promise<User | null> => {
  const v = (await cookies()).get(COOKIE)?.value;
  if (!v || !hasDb) return null;
  const at = v.lastIndexOf(".");
  const body = v.slice(0, at), a = Buffer.from(v.slice(at + 1)), b = Buffer.from(await sign(body));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  const [id, ver, exp] = body.split(".").map(Number);
  if (exp < Date.now()) return null;
  return ((await one("select id,login,name,role from users where id=$1 and token_version=$2 and active", [id, ver])) as User) ?? null;
});
/** 화면에서 로그인과 역할을 확인. 작업자는 현장 화면만 씁니다. */
export async function need(...roles: Role[]): Promise<User> {
  const u = await getUser();
  if (!u) redirect("/login");
  if (roles.length && u.role !== "admin" && !roles.includes(u.role)) redirect(u.role === "worker" ? "/shop" : "/?denied=1");
  return u;
}
export const OFFICE: Role[] = ["sales", "planner", "leader", "quality", "store"];
export const can = (u: User, ...roles: Role[]) => u.role === "admin" || roles.includes(u.role);
