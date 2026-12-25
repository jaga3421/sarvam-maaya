import type { Metadata, Viewport } from "next";
import { Status } from "@/components/ui/Status";
import { ServiceWorkerSetup } from "@/features/push/ServiceWorkerSetup";
import styles from "./app.module.css";

export const metadata: Metadata = {
  title: "Maaya",
  // The root layout describes the intro page. Say nothing more about these pages.
  description: null,
  openGraph: null,
  twitter: null,
  robots: { index: false, follow: false },
  // Linked here and not from a file in src/app, which would add it to the intro page too.
  manifest: "/app.webmanifest",
  icons: { icon: "/icon.svg", apple: "/icons/apple-touch-icon.png" },
  appleWebApp: { capable: true, title: "Maaya", statusBarStyle: "default" },
};

export const viewport: Viewport = { themeColor: "#fff8f3", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={styles.app}>
      {children}
      <Status />
      <ServiceWorkerSetup />
    </div>
  );
}
