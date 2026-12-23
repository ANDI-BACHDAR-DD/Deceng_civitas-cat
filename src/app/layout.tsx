import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

const site = process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000");
const description = "Latihan SKD dan SKB CPNS dengan susunan soal, waktu, dan aturan nilai yang sama seperti ujian aslinya, lengkap dengan posisimu terhadap tiga kali kuota formasi.";

export const metadata: Metadata = {
  metadataBase: new URL(site),
  title: { default: "CivitasCAT: latihan CAT CPNS", template: "%s | CivitasCAT" },
  description,
  openGraph: { type: "website", locale: "id_ID", siteName: "CivitasCAT", description },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="id"><body>{children}</body></html>;
}
