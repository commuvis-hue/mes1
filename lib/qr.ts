import QRCode from "qrcode";
import { headers } from "next/headers";
export const qr = (s: string) => QRCode.toString(s, { type: "svg", margin: 1 });
export async function siteUrl() {
  const h = await headers(), host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost";
  return `${h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https")}://${host}`;
}
