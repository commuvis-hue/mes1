import { createHash, timingSafeEqual } from "node:crypto";
import { hasDb, one, rows, tx } from "@/lib/db";

const STATES = ["RUN", "IDLE", "STOP", "ALARM"];
/** 설비 게이트웨이가 보내는 이벤트. 기획서의 MQTT 메시지와 같은 모양이며 배열로 최대 500건 */
export async function POST(req: Request) {
  if (!hasDb) return Response.json({ error: "DB 없음" }, { status: 503 });
  try {
    const saved = await one("select value from settings where key='ingest_key'");
    const given = createHash("sha256").update(req.headers.get("authorization")?.replace(/^Bearer /, "") ?? "").digest();
    if (!saved || !timingSafeEqual(given, Buffer.from(saved.value, "hex"))) return Response.json({ error: "연결 키가 맞지 않습니다" }, { status: 401 });
    const raw = await req.text();
    let list: any;
    try { list = JSON.parse(raw); } catch { return Response.json({ error: "JSON 형식이 아닙니다" }, { status: 400 }); }
    if (!Array.isArray(list)) list = [list];
    if (list.length > 500 || raw.length > 2_000_000) return Response.json({ error: "한 번에 500건까지 보낼 수 있습니다" }, { status: 413 });
    const eq = Object.fromEntries((await rows("select id,code from equipment")).map((e) => [e.code, e.id]));
    const result = { saved: 0, duplicate: 0, rejected: [] as { eventId: unknown; reason: string }[] };
    const good: { id: string; eq: number; state: string | null; vals: string | null; at: Date }[] = [];
    for (const e of list) {
      const at = new Date(e?.measuredAt), id = eq[String(e?.equipment)];
      const reason = typeof e?.eventId !== "string" || !e.eventId || e.eventId.length > 100 ? "eventId가 없습니다" : !id ? "등록되지 않은 설비입니다" : Number.isNaN(+at) || +at > Date.now() + 300e3 || +at < Date.now() - 30 * 864e5 ? "측정 시각을 확인하세요" : e.state != null && !STATES.includes(e.state) ? "상태는 RUN, IDLE, STOP, ALARM 중 하나입니다" : "";
      if (reason) result.rejected.push({ eventId: e?.eventId, reason });
      else good.push({ id: e.eventId, eq: id, state: e.state ?? null, vals: e.values ? JSON.stringify(e.values) : null, at });
    }
    good.sort((a, b) => a.eq - b.eq || +a.at - +b.at);
    await tx(async (db) => {
      result.saved = result.duplicate = 0;
      for (const id of new Set(good.map((g) => g.eq))) await rows("select 1 from equipment where id=$1 for update", [id], db);
      for (const g of good) {
        const isNew = await one("insert into equipment_events(event_id,equipment_id,state,vals,measured_at) values($1,$2,$3,$4,$5) on conflict do nothing returning 1", [g.id, g.eq, g.state, g.vals, g.at], db);
        if (!isNew) { result.duplicate++; continue; }
        result.saved++;
        if (!g.state) continue;
        const cur = await one("select * from equipment_states where equipment_id=$1 and ended_at is null", [g.eq], db);
        // 지난 시각의 이벤트는 기록만 하고 현재 상태를 되돌리지 않음
        if (cur && (cur.state === g.state || +new Date(cur.started_at) > +g.at)) continue;
        if (cur) await rows("update equipment_states set ended_at=$2 where id=$1", [cur.id, g.at], db);
        await rows("insert into equipment_states(equipment_id,state,started_at) values($1,$2,$3)", [g.eq, g.state, g.at], db);
      }
      if (Math.random() < 0.01) await rows("delete from equipment_events where measured_at<now()-interval '60 days'", [], db);
    });
    return Response.json(result);
  } catch (e) {
    console.error("설비 수신 오류", e);
    return Response.json({ error: "저장하지 못했습니다" }, { status: 500 });
  }
}
