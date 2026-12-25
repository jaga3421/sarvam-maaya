import type { Metadata, Viewport } from "next";
import { Status } from "@/components/ui/Status";
import styles from "./app.module.css";

export const metadata: Metadata = {
  title: "Maaya",
  // The root layout describes the intro page. Say nothing more about these pages.
  description: null,
  openGraph: null,
  twitter: null,
  robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: "Maaya", statusBarStyle: "default" },
};

export const viewport: Viewport = { themeColor: "#fff8f3", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={styles.app}>
      {children}
      <Status />
    </div>
  );
}
