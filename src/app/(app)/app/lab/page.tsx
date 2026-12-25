import { notFound } from "next/navigation";
import { Card } from "@/components/ui/Card";
import { canOpenLab } from "@/server/session";
import styles from "./lab.module.css";

export default async function LabPage() {
  if (!(await canOpenLab())) notFound();
  return (
    <main className={styles.lab}>
      <h1>Lab</h1>
      <Card>
        <p>No tests here yet.</p>
      </Card>
    </main>
  );
}
