import type { Metadata, Viewport } from "next";
import "@fontsource/ibm-plex-sans-kr/400.css";
import "@fontsource/ibm-plex-sans-kr/500.css";
import "@fontsource/ibm-plex-sans-kr/700.css";
import "./globals.css";
import { Toaster } from "@/components/Live";

export const metadata: Metadata = { title: { default: "aifusion MES", template: "%s | aifusion MES" }, robots: { index: false, follow: false } };
export const viewport: Viewport = { themeColor: "#17302a" };
export default function Root({ children }: { children: React.ReactNode }) {
  return <html lang="ko"><body>{children}<Toaster /></body></html>;
}
