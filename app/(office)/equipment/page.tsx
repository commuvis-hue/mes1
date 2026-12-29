import Act from "@/components/Act";
import { St, Table } from "@/components/Bits";
import { Live } from "@/components/Live";
import { can, need, OFFICE } from "@/lib/auth";
import { rows } from "@/lib/db";
import { eqState, mins, n, when } from "@/lib/labels";
import { equipmentNow } from "@/lib/queries";
export const metadata = { title: "설비" };
export default async function Page() {
  const u = await need(...OFFICE);
  // 오늘 0시(한국)부터 상태가 기록된 시간만 계획 시간으로 봄
  const [eq, oee, hist] = await Promise.all([equipmentNow(), rows(`with d as (select date_trunc('day',now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul' t0),
      s as (select equipment_id,sum(extract(epoch from coalesce(ended_at,now())-greatest(started_at,t0))) total,sum(extract(epoch from coalesce(ended_at,now())-greatest(started_at,t0))) filter(where state='RUN') run from equipment_states,d where coalesce(ended_at,now())>t0 and started_at<now() group by 1),
      p as (select r.equipment_id,sum(r.good) good,sum(r.good+r.defect) made,sum((r.good+r.defect)*o.std_minutes*60) std from production_results r join operations o on o.id=r.op_id,d where r.at>=t0 group by 1)
      select e.code,e.name,coalesce(s.total,0) total,coalesce(s.run,0) run,coalesce(p.good,0) good,coalesce(p.made,0) made,coalesce(p.std,0) std from equipment e left join s on s.equipment_id=e.id left join p on p.equipment_id=e.id where s.total>0 or p.made>0 order by e.code`),
    rows("select s.*,e.code,extract(epoch from coalesce(ended_at,now())-started_at) sec from equipment_states s join equipment e on e.id=s.equipment_id where s.state in('STOP','ALARM') order by s.started_at desc limit 50")]);
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  return (
    <>
      <Live every={15} />
      <div className="head"><h1>설비</h1><div className="acts">{can(u) && <Act path="system/ingest-key" label="설비 연결 키 만들기" note="설비 연결 프로그램이 쓰는 키를 새로 만듭니다. 전에 만든 키는 바로 못 쓰게 됩니다." submit="새 키 만들기" />}</div></div>
      <ul className="eqs">{eq.map((e) => <li key={e.id} className={e.state ?? ""}><b>{e.code}</b>{e.state ? eqState[e.state] : <span className="quiet">신호 없음</span>}<br /><span className="quiet">{e.wo_no ? `${e.wo_no} ${e.worker ?? ""}` : e.name}</span></li>)}</ul>
      {!eq.some((e) => e.state) && <p className="note">아직 설비에서 받은 신호가 없습니다. 함께 드린 설비 연결 프로그램(gateway)을 공장에 설치하면 가동, 정지, 알람이 여기에 표시됩니다.</p>}
      <section><h2>오늘 설비종합효율(OEE)</h2>
        <Table head={["설비", ["기록 시간"], ["가동률"], ["성능"], ["양품률"], ["OEE"]]} count={oee.length} empty="오늘 받은 신호나 실적이 없습니다">
          {oee.map((e) => { const a = e.total ? e.run / e.total : null, p = e.run && e.made ? e.std / e.run : null, q = e.made ? e.good / e.made : null; return <tr key={e.code}><td>{e.code} <span className="quiet">{e.name}</span></td><td className="n">{e.total ? mins(e.total) : "-"}</td><td className="n">{a == null ? "-" : pct(a)}</td><td className="n">{p == null ? "-" : pct(p)}</td><td className="n">{q == null ? "-" : pct(q)}</td><td className="n"><strong>{a != null && p != null && q != null ? pct(a * p * q) : "-"}</strong></td></tr>; })}
        </Table><p className="quiet">가동률은 신호를 받은 시간 중 가동한 비율, 성능은 가동 시간에 대한 기준 시간의 비율입니다. 성능이 100%를 넘으면 기준 시간이 실제보다 길게 잡힌 것입니다.</p></section>
      <section><h2>정지·알람 기록</h2><Table head={["설비", "상태", "시작", "끝", ["시간"]]} count={hist.length} empty="정지 기록이 없습니다">{hist.map((s) => <tr key={s.id}><td>{s.code}</td><td><St s={s.state} names={eqState} /></td><td className="nw">{when(s.started_at)}</td><td className="nw">{s.ended_at ? when(s.ended_at) : "계속"}</td><td className="n">{mins(s.sec)}</td></tr>)}</Table></section>
      {eq.some((e) => e.vals) && <section><h2>마지막 측정값</h2><Table head={["설비", "값", "시각"]} count={1}>{eq.filter((e) => e.vals).map((e) => <tr key={e.id}><td>{e.code}</td><td>{Object.entries(e.vals).map(([k, v]) => `${k} ${typeof v === "number" ? n(v) : String(v)}`).join(", ")}</td><td className="nw">{when(e.measured_at)}</td></tr>)}</Table></section>}
    </>
  );
}
