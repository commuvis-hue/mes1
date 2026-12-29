import Link from "next/link";
import Logo from "@/components/Logo";
import { Logout, Nav } from "@/components/Live";
import { need, OFFICE } from "@/lib/auth";
import { roleName } from "@/lib/labels";
export const dynamic = "force-dynamic";
export default async function Office({ children }: { children: React.ReactNode }) {
  const u = await need(...OFFICE);
  const items: [string, string][] = [["/", "오늘 현황"], ["/orders", "수주"], ["/work-orders", "작업지시"], ["/stock", "재고"], ["/quality", "품질"], ["/shipments", "출하"], ["/trace", "이력 추적"], ["/equipment", "설비"], ["/master", "기준정보"], ["/system", "사용자·기록"]];
  return (
    <div className="office">
      <div className="side">
        <Link href="/" aria-label="aifusion MES 첫 화면"><Logo /></Link>
        <Nav items={items} />
        <div className="me"><span>{u.name} ({roleName[u.role]})</span><Link href="/shop">현장 화면</Link><Link href="/board" target="_blank">현황판</Link><Logout /></div>
      </div>
      <main className="page">{children}</main>
    </div>
  );
}
