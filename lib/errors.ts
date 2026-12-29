import { Fail } from "./core";
/** 사용자에게 보여 줄 오류로 바꿉니다 */
export function toFail(e: any): Fail {
  if (e instanceof Fail) return e;
  if (e?.code === "23505") {
    if (e.constraint === "one_running_per_equipment") return new Fail("이 설비는 다른 작업에 쓰이고 있습니다", 409);
    return new Fail("이미 등록된 값입니다. 코드나 이름을 확인하세요", 409);
  }
  if (e?.code === "23503") return new Fail("연결된 정보를 찾을 수 없습니다");
  if (e?.code === "23514" || e?.code === "22003" || e?.code === "22P02") return new Fail("입력값을 확인하세요");
  console.error("처리하지 못한 오류", e);
  return new Fail("서버 오류로 저장하지 못했습니다. 잠시 뒤 다시 시도하세요", 500);
}
