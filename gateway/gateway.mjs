// 공장 안의 PC에서 실행합니다. MQTT 브로커의 설비 메시지를 받아 MES로 보냅니다.
// 인터넷이 끊기면 파일에 보관했다가 순서대로 다시 보냅니다(기본 72시간).
import { appendFileSync, existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import mqtt from "mqtt";

const { MES_URL, MES_KEY, MQTT_URL = "mqtt://localhost:1883", MQTT_USERNAME, MQTT_PASSWORD, MQTT_TOPIC = "+/+/+/+/state", KEEP_HOURS = "72", QUEUE_FILE = "queue.jsonl" } = process.env;
if (!MES_URL || !MES_KEY) { console.error("MES_URL과 MES_KEY를 설정하세요"); process.exit(1); }

let queue = existsSync(QUEUE_FILE) ? readFileSync(QUEUE_FILE, "utf8").split("\n").flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } }) : [];
if (queue.length) console.log(`지난번에 보내지 못한 ${queue.length}건을 이어서 보냅니다`);
const rewrite = () => { writeFileSync(`${QUEUE_FILE}.tmp`, queue.map((e) => JSON.stringify(e) + "\n").join("")); renameSync(`${QUEUE_FILE}.tmp`, QUEUE_FILE); };

const client = mqtt.connect(MQTT_URL, { clientId: "aifusion-mes-gateway", clean: false, username: MQTT_USERNAME, password: MQTT_PASSWORD });
client.on("connect", () => { console.log("브로커에 연결했습니다"); client.subscribe(MQTT_TOPIC, { qos: 1 }, (e) => e && console.error("구독 실패", e.message)); });
client.on("error", (e) => console.error("브로커 오류", e.message));
client.on("message", (topic, buf) => {
  let e;
  try { e = JSON.parse(buf.toString()); } catch { return console.error(`JSON이 아닌 메시지: ${topic}`); }
  e.equipment ??= topic.split("/")[3];
  if (!e.eventId || !e.measuredAt) return console.error(`eventId나 measuredAt이 없는 메시지: ${topic}`);
  appendFileSync(QUEUE_FILE, JSON.stringify(e) + "\n"); // 파일에 먼저 남긴 뒤 보냄
  queue.push(e);
});

let sending = false, down = false;
async function push() {
  if (sending || !queue.length) return;
  sending = true;
  try {
    const limit = Date.now() - Number(KEEP_HOURS) * 3600e3, old = queue.filter((e) => Date.parse(e.measuredAt) < limit).length;
    if (old) { queue = queue.filter((e) => !(Date.parse(e.measuredAt) < limit)); rewrite(); console.error(`보관 시간이 지난 ${old}건을 버렸습니다`); }
    while (queue.length) {
      const batch = queue.slice(0, 200);
      const r = await fetch(`${MES_URL.replace(/\/$/, "")}/api/ingest`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${MES_KEY}` }, body: JSON.stringify(batch), signal: AbortSignal.timeout(20000) });
      if (!r.ok) throw new Error(`MES 응답 ${r.status} ${r.status === 401 ? "연결 키를 확인하세요" : ""}`);
      const j = await r.json();
      for (const x of j.rejected) console.error(`거절: ${x.eventId} ${x.reason}`);
      queue = queue.slice(batch.length); rewrite();
      if (down) { console.log("다시 연결했습니다"); down = false; }
      console.log(`전송 ${j.saved}건, 중복 ${j.duplicate}건`);
    }
  } catch (e) { if (!down) console.error(`보내지 못해 보관합니다: ${e.message}`); down = true; } finally { sending = false; }
}
setInterval(push, 2000);
