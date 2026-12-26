// The way to the sign-in page when a session has ended. Advice about pain is read first: nothing may take it away.

let readers = 0;
let isDue = false;

export function openSignIn(): void {
  if (readers > 0) isDue = true;
  else window.location.assign("/login");
}

/** For advice that has said itself that the session is over. A page without advice stays, because somebody may be typing there. */
export function openSignInAfterAdvice(): void {
  if (readers > 0) isDue = true;
}

/** Until the function it gives back is called, the page stays. Then the sign-in page opens, if it was due. */
export function holdSignIn(): () => void {
  readers++;
  return () => {
    readers--;
    // One advice can take the place of another.
    setTimeout(() => {
      if (readers > 0 || !isDue) return;
      isDue = false;
      openSignIn();
    }, 0);
  };
}
