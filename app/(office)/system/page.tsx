import Act, { type Field } from "@/components/Act";
import { Table } from "@/components/Bits";
import { can, need, OFFICE } from "@/lib/auth";
import { rows } from "@/lib/db";
import { roleName, when } from "@/lib/labels";
export const metadata = { title: "사용자·기록" };
const act: Record<string, string> = { "orders": "수주 등록", "orders/:id/lines": "수주 품목 추가", "order-lines/:id/update": "수주 변경", "orders/:id/cancel": "수주 취소", "shipments": "출하", "work-orders": "작업지시 생성", "work-orders/:id/update": "작업지시 변경", "work-orders/:id/confirm": "작업지시 확정", "work-orders/:id/release": "작업지시 배포", "work-orders/:id/cancel": "작업지시 취소", "work-orders/:id/close": "작업지시 마감", "work-orders/:id/ack-drawing": "도면 확인", "operations/:id/assign": "작업 배정", "operations/:id/start": "작업 시작", "operations/:id/pause": "일시정지", "operations/:id/results": "실적 입력", "results/:id/reverse": "실적 정정", "operations/:id/materials": "자재 투입", "consumptions/:id/reverse": "투입 정정", "nonconformities/:id/decide": "불량 처리", "receipts": "자재 입고", "lots/:id/inspect": "검사 판정", "lots/:id/issue": "자재 불출", "lots/:id/return": "자재 반납", "lots/:id/adjust": "재고 조정", "items": "품목 등록", "items/:id/update": "품목 수정", "items/import": "품목 일괄 등록", "items/:id/bom": "BOM 새 버전", "items/:id/routing": "공정 새 버전", "items/:id/specs": "검사 기준 수정", "users": "사용자 등록", "users/:id/update": "사용자 수정", "system/ingest-key": "설비 연결 키 생성", "system/sample": "예시 데이터" };
const show = (v: any) => (v == null ? "" : JSON.stringify(v).replace(/[{}"]/g, "").slice(0, 160));
export default async function Page() {
  const u = await need(...OFFICE), admin = can(u), log = can(u, "planner");
  const us = admin ? await rows("select id,login,name,role,active,locked_until>now() locked from users order by active desc,role,name") : [];
  const lg = log ? await rows("select a.*,u.name who from audit_log a left join users u on u.id=a.user_id order by a.id desc limit 200") : [];
  const roles = Object.entries(roleName).map(([value, label]) => ({ value, label }));
  const f = (x?: any): Field[] => [...(x ? [] : [{ name: "login", label: "아이디" }]), { name: "name", label: "이름", value: x?.name }, { name: "role", label: "역할", type: "select", options: roles, value: x?.role }, { name: "password", label: x ? "새 비밀번호" : "비밀번호", type: "password", required: !x, hint: `작업자는 6자, 나머지는 10자 이상${x ? ". 바꾸지 않으면 비워 두세요" : ""}` }, ...(x ? [{ name: "active", label: "사용", type: "select" as const, value: x.active ? "yes" : "no", options: [{ value: "yes", label: "사용함" }, { value: "no", label: "사용 안 함" }] }] : [])];
  return (
    <>
      <div className="head"><h1>사용자·기록</h1><div className="acts"><Act path="auth/password" label="내 비밀번호 변경" submit="변경" fields={[{ name: "current", label: "현재 비밀번호", type: "password" }, { name: "password", label: "새 비밀번호", type: "password", hint: "10자 이상(작업자는 6자 이상)" }]} />{admin && <Act path="users" label="사용자 등록" kind="main" fields={f()} />}</div></div>
      {admin && <section><h2>사용자</h2><Table head={["이름", "아이디", "역할", "상태", ""]} count={us.length}>{us.map((x) => <tr key={x.id}><td>{x.name}</td><td>{x.login}</td><td>{roleName[x.role as keyof typeof roleName]}</td><td>{!x.active ? "사용 안 함" : x.locked ? <span className="warn">잠김</span> : "사용"}</td><td><Act path={`users/${x.id}/update`} label="수정" kind="sm" title={`${x.name} 수정`} submit="저장" fields={f(x)} /></td></tr>)}</Table></section>}
      {log ? <section><h2>변경 기록</h2><Table head={["시각", "사용자", "한 일", "대상", "바꾸기 전", "바꾼 뒤", "사유"]} count={lg.length}>{lg.map((a) => <tr key={a.id}><td className="nw">{when(a.at)}</td><td className="nw">{a.who}</td><td className="nw">{act[a.action] ?? a.action}</td><td className="nw">{a.target}</td><td className="quiet">{show(a.before)}</td><td className="quiet">{show(a.after)}</td><td>{a.reason}</td></tr>)}</Table><p className="quiet">최근 200건입니다. 이 화면에서는 기록을 고치거나 지울 수 없습니다.</p></section> : <p className="quiet">변경 기록은 생산관리와 관리자가 볼 수 있습니다.</p>}
    </>
  );
}
