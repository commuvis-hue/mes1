"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { flush, type Job, readQueue, writeQueue } from "./client";
/** 통신이 끊겼을 때 쌓인 실적을 보여 주고 다시 보냅니다 */
export default function Queue({ user }: { user: number }) {
  const [q, setQ] = useState<Job[]>([]), router = useRouter();
  useEffect(() => {
    const load = () => setQ(readQueue());
    const go = async () => { if (readQueue().some((j) => j.user === user && !j.error) && (await flush(user))) router.refresh(); };
    load(); go();
    window.addEventListener("mes-queue", load); window.addEventListener("storage", load); window.addEventListener("online", go);
    const t = setInterval(go, 5000);
    return () => { window.removeEventListener("mes-queue", load); window.removeEventListener("storage", load); window.removeEventListener("online", go); clearInterval(t); };
  }, [user, router]);
  const mine = q.filter((j) => j.user === user && !j.error), bad = q.filter((j) => j.user === user && j.error), other = q.filter((j) => j.user !== user).length;
  return (
    <>
      {mine.length > 0 && <div className="note" role="status"><strong>통신이 끊겨 {mine.length}건을 태블릿에 저장했습니다.</strong> 연결되면 순서대로 보냅니다. {mine.map((j) => j.label).join(", ")}</div>}
      {bad.map((j) => <div className="note bad" key={j.id} role="alert"><strong>저장되지 않은 입력: {j.label}</strong><br />{j.error} <button type="button" className="btn sm" onClick={() => writeQueue(readQueue().filter((x) => x.id !== j.id))}>확인하고 지우기</button></div>)}
      {other > 0 && <p className="note">다른 작업자가 입력한 {other}건이 이 태블릿에 남아 있습니다. 그 작업자가 로그인하면 전송됩니다.</p>}
    </>
  );
}
