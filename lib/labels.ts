export type Role = "sales" | "planner" | "leader" | "worker" | "quality" | "store" | "admin";
export const roleName: Record<Role, string> = { sales: "영업", planner: "생산관리", leader: "반장", worker: "작업자", quality: "품질", store: "창고", admin: "관리자" };
export const woStatus: Record<string, string> = { planned: "계획", confirmed: "확정", released: "배포", running: "진행 중", paused: "일시정지", done: "완료", closed: "마감", cancelled: "취소" };
export const opStatus: Record<string, string> = { waiting: "대기", running: "작업 중", paused: "일시정지", done: "완료" };
export const lotQuality: Record<string, string> = { hold: "검사 대기", pass: "합격", fail: "불합격" };
export const txKind: Record<string, string> = { receipt: "입고", issue: "불출", return: "반납", consume: "생산 투입", produce: "생산 입고", ship: "출하", adjust: "실사 조정", reverse: "정정" };
export const eqState: Record<string, string> = { RUN: "가동", IDLE: "대기", STOP: "정지", ALARM: "알람" };
export const orderStatus: Record<string, string> = { open: "접수", making: "생산 중", partial: "일부 출하", shipped: "완료", cancelled: "취소" };

const num = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 3 });
export const n = (v: unknown) => (v == null ? "-" : num.format(Number(v)));
const dt = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
export const when = (v: unknown) => (v ? dt.format(new Date(v as string)) : "-");
export const today = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());
export const mins = (s: number) => (s < 60 ? `${Math.round(s)}초` : s < 3600 ? `${Math.round(s / 60)}분` : `${Math.floor(s / 3600)}시간 ${Math.round((s % 3600) / 60)}분`);
