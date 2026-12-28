import type { Metadata, Viewport } from "next";
import { redirect } from "next/navigation";
import { ButtonLink } from "@/components/ui/ButtonLink";
import { AccountForm } from "@/features/login/AccountForm";
import { Front } from "@/features/login/Front";
import { Pitch } from "@/features/login/Pitch";
import styles from "@/features/login/login.module.css";
import { UNSAVED, UNSAVED_OUTSIDE } from "@/features/unsaved";
import { UnsavedNote } from "@/features/UnsavedNote";
import { ABOUT } from "@/app/about";
import { isInvited, placeOfVisitor, signInWays } from "@/server/session";

// The layout says nothing about its pages and keeps them out of search. This one is for everybody.
export const metadata: Metadata = { ...ABOUT, robots: { index: true, follow: true } };
export const viewport: Viewport = { themeColor: "#ffb300" };

export default async function HomePage() {
  const place = await placeOfVisitor();
  if (place) redirect(place);
  const isKnown = await isInvited();
  const ways = isKnown ? signInWays() : null;
  return (
    <Front words={<Pitch />}>
      <UnsavedNote text={isKnown ? UNSAVED : UNSAVED_OUTSIDE} isOutside />
      {ways && <AccountForm ways={ways} isShort />}
      {isKnown && !ways && <ButtonLink href="/login?demo">Try the demo</ButtonLink>}
      {!isKnown && (
        <div className={styles.form}>
          <ButtonLink href="/login">Log in or sign up</ButtonLink>
          <ButtonLink href="/login?demo" tone="plain" className={styles.demo}>Try the demo</ButtonLink>
        </div>
      )}
    </Front>
  );
}
