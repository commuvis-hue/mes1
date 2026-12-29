import type { ReactNode } from "react";
import type { Row } from "@/lib/db";
import { n } from "@/lib/labels";

const tone: Record<string, string> = { running: "go", RUN: "go", making: "go", pass: "end", paused: "hold", hold: "hold", partial: "hold", STOP: "hold", done: "end", closed: "end", shipped: "end", fail: "bad", ALARM: "bad" };
export const St = ({ s, names }: { s: string; names: Record<string, string> }) => <span className={`st ${tone[s] ?? ""}`}>{names[s] ?? s}</span>;
export const Table = ({ head, children, empty = "아직 없습니다", count }: { head: (string | [string])[]; children: ReactNode; empty?: string; count: number }) =>
  count ? <div className="tw"><table><thead><tr>{head.map((h, i) => <th key={i} className={Array.isArray(h) ? "n" : ""}>{Array.isArray(h) ? h[0] : h}</th>)}</tr></thead><tbody>{children}</tbody></table></div> : <div className="tw"><p className="empty">{empty}</p></div>;
/** 공정 줄: 공정마다 끝난 수량을 채워 보여 줍니다 */
export function Rail({ ops, big }: { ops: Row[]; big?: boolean }) {
  return (
    <ul className={`rail ${big ? "lg" : ""}`}>
      {ops.map((o) => {
        const goal = Math.max(o.qty, 1), g = Math.min(100, (o.good / goal) * 100), d = Math.min(100 - g, (o.defect / goal) * 100);
        return <li key={o.op_id ?? o.id} className={o.status === "running" ? "on" : ""}><div className="bar" role="img" aria-label={`${o.process} 양품 ${o.good}, 불량 ${o.defect}, 목표 ${o.qty}`}><i style={{ width: `${g}%` }} /><b style={{ width: `${d}%` }} /></div><span><em style={{ fontStyle: "normal" }}>{o.process}</em>{n(o.good)}/{n(o.qty)}</span></li>;
      })}
    </ul>
  );
}
