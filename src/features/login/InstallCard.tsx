import { Card } from "@/components/ui/Card";
import { FocusHeading } from "@/components/ui/FocusHeading";
import styles from "./login.module.css";

/** Only for invited visitors, so keep it a server component. See People.tsx. */
export function InstallCard() {
  return (
    <Card className={styles.install}>
      <FocusHeading>Put Maaya on your Home Screen</FocusHeading>
      <p>The coach can only ring you from there.</p>
      <ol>
        <li>Tap the Share button.</li>
        <li>Choose “Add to Home Screen”, then “Add”.</li>
        <li>Open Maaya from its icon and enter your invite code again.</li>
      </ol>
    </Card>
  );
}
