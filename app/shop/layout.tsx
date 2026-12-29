import Link from "next/link";
import { Logout } from "@/components/Live";
import Queue from "@/components/Queue";
import { need } from "@/lib/auth";
import { roleName } from "@/lib/labels";
export const dynamic = "force-dynamic";
export const metadata = { title: "현장" };
export default async function Shop({ children }: { children: React.ReactNode }) {
  const u = await need("worker", "leader", "quality", "planner", "store");
  return <div className="shop"><header className="shop-top"><Link href="/shop"><b>오늘의 작업</b></Link><div className="acts"><span>{u.name} ({roleName[u.role]})</span>{u.role !== "worker" && <Link href="/">사무실 화면</Link>}<Logout /></div></header><main className="shop-in"><Queue user={u.id} />{children}</main></div>;
}
