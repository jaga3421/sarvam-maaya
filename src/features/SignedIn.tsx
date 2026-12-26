"use client";

import { type ReactNode, useLayoutEffect, useSyncExternalStore } from "react";
import { Banner } from "@/components/ui/Banner";
import { LoadAgain } from "@/components/ui/ErrorNote";
import { isOtherPerson, onOtherPerson, setPerson } from "./request";
import styles from "./signed-in.module.css";

/**
 * Around every page that is about a person, with `key={owner}`, so that nothing of one person stays for the next. All
 * its requests name that person. When another tab has changed who is signed in, the server refuses them, and this says
 * so. The page stays as it is until the person loads it again, because something typed can still be on it.
 */
export function SignedIn({ owner, children }: { owner: string | null; children: ReactNode }) {
  // Not useEffect: the pages inside send their first requests from theirs.
  useLayoutEffect(() => setPerson(owner), [owner]);
  const isOther = useSyncExternalStore(onOtherPerson, isOtherPerson, () => false);
  return (
    <>
      {isOther && (
        <div role="alert" className={styles.notice}>
          <Banner tone="warn">
            <p>Somebody else is signed in on this device now. This page is still about the person before, and it saves nothing more. What you typed stays here until you load again.</p>
            <LoadAgain />
          </Banner>
        </div>
      )}
      {children}
    </>
  );
}
