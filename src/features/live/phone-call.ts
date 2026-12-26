import { useCallback, useEffect, useEffectEvent, useState } from "react";
import type { Id } from "@/domain/types";
import { askPhone, isPhoneApp } from "../push/phone";

// Only for our Android app. There the phone itself rings, and shows this page over the lock screen during a call.

/**
 * Tells the phone that this page shows the ringing call, so that the phone stops ringing for it. `isAnswered` says that
 * the person has already tapped Answer on the phone's own screen. Null until the phone has replied. In a browser it is
 * always false.
 */
export function useAnswered(callId: Id | null): { isAnswered: boolean | null; use: () => void } {
  const [reply, setReply] = useState<{ callId: Id; isAnswered: boolean } | null>(null);
  useEffect(() => {
    if (!callId || !isPhoneApp()) return;
    let isOver = false;
    const keep = (isAnswered: boolean) => {
      if (!isOver) setReply({ callId, isAnswered });
    };
    askPhone<{ isAnswered: boolean }>("showsCall", { call: callId }).then((answer) => keep(answer.isAnswered), () => keep(false));
    return () => void (isOver = true);
  }, [callId]);
  const use = useCallback(() => setReply((now) => now && { ...now, isAnswered: false }), []);
  return { isAnswered: !callId || !isPhoneApp() ? false : reply?.callId === callId ? reply.isAnswered : null, use };
}

/**
 * Tells the phone when the call of this page has nothing to answer, because it is over or could not be loaded. Until then
 * the phone waits above its lock screen, with this page covered. `isSettled` is false while the call may still begin.
 */
export function useNoCall(callId: Id | null, isSettled: boolean): void {
  useEffect(() => {
    if (callId && isSettled && isPhoneApp()) askPhone("hasNoCall", { call: callId }).catch(() => {});
  }, [callId, isSettled]);
}

/**
 * Keeps what to do about pain above the lock screen after a call, also when it comes a moment after the end. `close` does
 * its work once the phone has covered this page: then nothing else of it shows there.
 */
export function useAdvice(isOn: boolean): { close: (work: () => void) => void } {
  useEffect(() => {
    if (!isOn || !isPhoneApp()) return;
    askPhone("showsAdvice", { isOn: true }).catch(() => {});
    return () => void askPhone("showsAdvice", { isOn: false }).catch(() => {});
  }, [isOn]);
  const close = (work: () => void) =>
    isPhoneApp() ? void askPhone("showsAdvice", { isOn: false }).then(work, work) : work();
  return { close };
}

/**
 * From the answer to the end. The phone keeps the screen on, the call goes on when the screen is turned off, and its
 * notification has a button to hang up. After the end a locked phone waits a little for a late report
 * about pain, and then asks for its PIN.
 */
export function usePhoneCall(isOn: boolean, usesMic: boolean, onHangUp: () => void): void {
  useEffect(() => {
    if (!isOn || !isPhoneApp()) return;
    return () => void askPhone("callOff").catch(() => {});
  }, [isOn]);
  // Asked again once the call is live: only then is the microphone surely allowed.
  useEffect(() => {
    if (isOn && isPhoneApp()) askPhone("callOn", { usesMic }).catch(() => {});
  }, [isOn, usesMic]);
  const hangUp = useEffectEvent(onHangUp);
  useEffect(() => {
    if (!isOn) return;
    const listen = () => hangUp();
    window.addEventListener("phone:hangup", listen);
    return () => window.removeEventListener("phone:hangup", listen);
  }, [isOn]);
}
