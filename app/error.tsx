"use client";
export default function E({ reset }: { reset: () => void }) {
  return <main className="page"><h1>화면을 불러오지 못했습니다</h1><p>데이터베이스 연결이 잠시 끊겼을 수 있습니다. 입력한 기록은 저장된 상태로 남아 있습니다.</p><div><button className="btn main" onClick={reset}>다시 불러오기</button></div></main>;
}
