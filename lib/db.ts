import pg from "pg";

pg.types.setTypeParser(1082, (v) => v); // date는 문자열 그대로
pg.types.setTypeParser(1700, Number);
pg.types.setTypeParser(20, Number);

export type Row = Record<string, any>;
export type Db = { query: (sql: string, params?: unknown[]) => Promise<{ rows: Row[] }> };

const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
export const hasDb = !!url;
const g = globalThis as unknown as { mesPool?: pg.Pool };
export function pool() {
  if (!url) throw new Error("DATABASE_URL이 없습니다");
  if (!g.mesPool) {
    g.mesPool = new pg.Pool({ connectionString: url, max: 5, idleTimeoutMillis: 5000, connectionTimeoutMillis: 15000 });
    g.mesPool.on("error", (e) => console.error("DB 연결 오류", e.message));
  }
  return g.mesPool;
}
export const rows = async (sql: string, params: unknown[] = [], db: Db = pool()): Promise<Row[]> => (await db.query(sql, params)).rows;
export const one = async (sql: string, params: unknown[] = [], db: Db = pool()): Promise<Row | undefined> => (await rows(sql, params, db))[0];

export async function tx<T>(fn: (db: Db) => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) {
    const c = await pool().connect();
    try {
      await c.query("begin");
      const r = await fn(c as unknown as Db);
      await c.query("commit");
      return r;
    } catch (e: any) {
      await c.query("rollback").catch(() => {});
      if ((e.code === "40P01" || e.code === "40001") && i < 2) continue;
      throw e;
    } finally {
      c.release();
    }
  }
}
/** 한국 날짜 */
export const TODAY = "(now() at time zone 'Asia/Seoul')::date";
