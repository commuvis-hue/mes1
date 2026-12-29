import { redirect } from "next/navigation";
import { getUser } from "@/lib/auth";
import { hasDb, one } from "@/lib/db";
import LoginForm from "./LoginForm";
export const dynamic = "force-dynamic";
export const metadata = { title: "로그인" };
export default async function Page() {
  let problem = "";
  if (!hasDb) problem = "데이터베이스가 연결되지 않았습니다. Vercel의 Storage에서 Postgres를 이 프로젝트에 연결한 뒤 다시 배포하세요.";
  else try {
    if (!(await one("select 1 from users limit 1"))) problem = "관리자 계정이 없습니다. Vercel 환경 변수에 ADMIN_PASSWORD(10자 이상)를 넣고 다시 배포하세요.";
  } catch (e: any) {
    console.error(e);
    problem = e.code === "42P01" ? "테이블이 아직 없습니다. 데이터베이스를 연결한 상태에서 다시 배포하세요." : "데이터베이스에 접속하지 못했습니다. 잠시 뒤 새로고침하세요.";
  }
  if (!problem) { const u = await getUser(); if (u) redirect(u.role === "worker" ? "/shop" : "/"); }
  return <main className="login">{problem ? <div className="box"><h1>설정이 필요합니다</h1><p>{problem}</p></div> : <LoginForm />}</main>;
}
