// 설비 없이 시험할 때 씁니다. 가짜 가동 신호를 MES에 바로 보냅니다.
const { MES_URL, MES_KEY, EQUIPMENT = "SAW-01,SAW-02,CNC-01,CNC-02,WLD-01,WLD-02,WLD-03" } = process.env;
if (!MES_URL || !MES_KEY) { console.error("MES_URL과 MES_KEY를 설정하세요"); process.exit(1); }
const pick = () => { const x = Math.random(); return x < 0.7 ? "RUN" : x < 0.88 ? "IDLE" : x < 0.96 ? "STOP" : "ALARM"; };
async function tick() {
  const list = EQUIPMENT.split(",").map((equipment) => { const state = pick(); return { eventId: crypto.randomUUID(), equipment, state, measuredAt: new Date().toISOString(), values: { currentA: state === "RUN" ? Math.round(1500 + Math.random() * 700) / 10 : 0 } }; });
  try { const r = await fetch(`${MES_URL.replace(/\/$/, "")}/api/ingest`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${MES_KEY}` }, body: JSON.stringify(list) }); console.log(r.status, await r.text()); } catch (e) { console.error(e.message); }
}
await tick();
if (!process.argv.includes("--once")) setInterval(tick, 10000);
