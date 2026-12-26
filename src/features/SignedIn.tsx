"use client";

import { type ReactNode, useLayoutEffect, useMemo, useSyncExternalStore } from "react";
import { Banner } from "@/components/ui/Banner";
import { LoadAgain } from "@/components/ui/ErrorNote";
import { apiFor } from "./api";
import { isOtherPerson, onOtherPerson, setPerson } from "./request";
import styles from "./signed-in.module.css";
import { HasAccount, PageApi } from "./useApi";

/**
 * Around every page that is about a person, with `key={owner}`, so that nothing of one person stays for the next. All
 * its requests name that person. When another tab has changed who is signed in, the server refuses them, and this says
 * so. The page stays as it is until the person loads it again, because something typed can still be on it.
 */
export function SignedIn({ owner, hasAccount = false, children }: { owner: string | null; hasAccount?: boolean; children: ReactNode }) {
  // Not useEffect: the pages inside send their first requests from theirs.
  useLayoutEffect(() => setPerson(owner), [owner]);
  const api = useMemo(() => apiFor(owner), [owner]);
  const isOther = useSyncExternalStore(onOtherPerson, isOtherPerson, () => false);
  return (
    <PageApi value={api}>
      {isOther && (
        <div role="alert" className={styles.notice}>
          <Banner tone="warn">
            <p>Somebody else is signed in on this device now. This page saves nothing more. What you typed stays until you load again.</p>
            <LoadAgain />
          </Banner>
        </div>
      )}
      <HasAccount value={hasAccount}>{children}</HasAccount>
    </PageApi>
  );
}
