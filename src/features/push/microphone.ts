import { useEffect, useState, useSyncExternalStore } from "react";
import { allowPhone, isPhoneApp, onPhoneState, phoneState } from "./phone";

/** "asking" until the browser or the phone has said how it is. */
export type MicrophoneState = "asking" | "granted" | "default" | "denied" | "missing";

const NAMES: Record<string, MicrophoneState> = { granted: "granted", denied: "denied", prompt: "default" };

/** Whether the coach can hear the person on this device, and the question for it. Nothing is recorded here. */
export function useMicrophone(): { state: MicrophoneState; ask: () => Promise<void> } {
  const phone = useSyncExternalStore(onPhoneState, phoneState, () => null);
  const [state, setState] = useState<MicrophoneState>("asking");
  useEffect(() => {
    if (isPhoneApp()) return;
    let status: PermissionStatus | undefined;
    let isShown = true;
    const read = () => {
      if (isShown && status) setState(NAMES[status.state] ?? "default");
    };
    const look = async () => {
      if (!navigator.mediaDevices?.getUserMedia) return setState("missing");
      try {
        status = await navigator.permissions.query({ name: "microphone" as PermissionName });
        read();
        status.addEventListener("change", read);
      } catch {
        // This browser does not tell before it is asked.
        if (isShown) setState("default");
      }
    };
    void look();
    return () => {
      isShown = false;
      status?.removeEventListener("change", read);
    };
  }, []);

  const ask = async () => {
    if (isPhoneApp()) return void (await allowPhone());
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      for (const track of stream.getTracks()) track.stop();
      setState("granted");
    } catch (error) {
      setState(error instanceof DOMException && error.name === "NotAllowedError" ? "denied" : "missing");
    }
  };
  return { state: isPhoneApp() ? (phone?.microphone ?? "asking") : state, ask };
}
