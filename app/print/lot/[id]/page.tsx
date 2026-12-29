import { notFound } from "next/navigation";
import { PrintButton } from "@/components/Live";
import { need, OFFICE } from "@/lib/auth";
import { qr } from "@/lib/qr";
import { lotList } from "@/lib/queries";
export const dynamic = "force-dynamic";
export const metadata = { title: "LOT 라벨" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await need(...OFFICE);
  const id = Number((await params).id), l = Number.isInteger(id) && id < 2e9 ? (await lotList("l.id=$1", [id]))[0] : null;
  if (!l) notFound();
  return <main className="paper"><div className="acts noprint"><PrintButton /></div><div className="label"><div className="qr" dangerouslySetInnerHTML={{ __html: await qr(l.no) }} /><div><strong>{l.no}</strong><p>{l.item}</p><p>{l.code}</p><p>{l.heat_no ? `제조 번호 ${l.heat_no}` : l.wo_no}</p></div></div></main>;
}
