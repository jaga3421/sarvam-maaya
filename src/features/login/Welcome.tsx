import { FocusHeading } from "@/components/ui/FocusHeading";
import styles from "./login.module.css";

/**
 * Holds the place of the person cards until sample people exist.
 * Keep this a server component. The scripts of a page go to every visitor, also before the code is right, so text
 * for invited people must stay on the server and be passed down to client parts as props.
 */
export function Welcome() {
  return (
    <div className={styles.form}>
      <FocusHeading>You’re in.</FocusHeading>
      <p>Your code works on this device from now on. There is nothing more to see yet, so come back soon.</p>
    </div>
  );
}
