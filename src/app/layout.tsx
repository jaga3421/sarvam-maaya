import type { Metadata, Viewport } from "next";
import { Anybody, Hanken_Grotesk } from "next/font/google";
import { Analytics } from "@vercel/analytics/next";
import { siteAddress } from "@/server/config";
import "./globals.css";

const display = Anybody({ subsets: ["latin"], axes: ["wdth"], variable: "--font-display", display: "swap" });
const body = Hanken_Grotesk({ subsets: ["latin"], variable: "--font-body", display: "swap" });

const description = "Maaya is a workout coach for people who are just getting started.";

export const metadata: Metadata = {
  metadataBase: siteAddress(),
  title: "Maaya: the coach who notices",
  description,
  openGraph: { title: "Maaya: the coach who notices", description, siteName: "Maaya", type: "website", url: "/" },
  twitter: { card: "summary_large_image", title: "Maaya: the coach who notices", description },
};

export const viewport: Viewport = { themeColor: "#ffb300", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${body.variable}`}>
      <body>
        {children}
        <Analytics />
      </body>
    </html>
  );
}
