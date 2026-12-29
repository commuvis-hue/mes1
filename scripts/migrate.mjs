// 배포할 때 테이블을 만들거나 바꿉니다. 이미 적용한 파일은 건너뜁니다.
import { readdirSync, readFileSync } from "node:fs";
import { randomBytes, scryptSync } from "node:crypto";
import pg from "pg";

const url = process.env.DATABASE_URL_UNPOOLED || process.env.POSTGRES_URL_NON_POOLING || process.env.DATABASE_URL || process.env.POSTGRES_URL;
if (!url) {
  console.log("[DB] DATABASE_URL이 없어 테이블 준비를 건너뜁니다. DB를 연결한 뒤 다시 배포하세요.");
  process.exit(0);
}
const db = new pg.Client({ connectionString: url });
await db.connect();
try {
  await db.query("select pg_advisory_lock(727001)");
  await db.query("create table if not exists migrations(name text primary key, at timestamptz default now())");
  const dir = new URL("../database/", import.meta.url);
  for (const name of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    if ((await db.query("select 1 from migrations where name=$1", [name])).rowCount) continue;
    await db.query("begin");
    try {
      await db.query(readFileSync(new URL(name, dir), "utf8"));
      await db.query("insert into migrations(name) values($1)", [name]);
      await db.query("commit");
      console.log(`[DB] ${name} 적용`);
    } catch (e) {
      await db.query("rollback");
      throw e;
    }
  }
  const { rowCount } = await db.query("select 1 from users limit 1");
  if (!rowCount) {
    const pw = process.env.ADMIN_PASSWORD || "";
    if (pw.length < 10) console.log("[DB] ADMIN_PASSWORD가 없거나 10자보다 짧아 관리자 계정을 만들지 않았습니다. 값을 넣고 다시 배포하세요.");
    else {
      const salt = randomBytes(16).toString("hex");
      await db.query("insert into users(login,name,role,pw_hash) values('admin','관리자','admin',$1)", [`${salt}:${scryptSync(pw, salt, 64).toString("hex")}`]);
      console.log("[DB] 관리자 계정(admin)을 만들었습니다.");
    }
  }
} finally {
  await db.end();
}
