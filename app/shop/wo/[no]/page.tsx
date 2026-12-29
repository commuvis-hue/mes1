import { redirect } from "next/navigation";
/** QR 지시서를 휴대폰이나 태블릿으로 찍으면 열리는 주소 */
export default async function Page({ params }: { params: Promise<{ no: string }> }) {
  redirect(`/shop?wo=${encodeURIComponent((await params).no)}`);
}
