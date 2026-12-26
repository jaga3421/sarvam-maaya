import type { ActiveCall, CallCreated, CreateCall } from "@/contracts/calls";
import { askForCall, claimCall, claimLostCall } from "@/domain/calls";
import { applyPushResults, type PushResult } from "@/domain/devices";
import { DomainError } from "@/domain/errors";
import { addSeconds } from "@/domain/time";
import type { Device, Id } from "@/domain/types";
import type { Actor } from "@/ports/store";
import { change, type Deps } from "./deps";
import { activeCall, callCard, urgentCallId } from "./views";

export interface Rang { rang: boolean; /** How many devices took the push. */ pushed: number }

/** The second call after a confirmed log waits this long, so the person can read the screen first. */
export const RING_AFTER_LOG_SECONDS = 10;
/** Timers can fire a moment early. */
const TIMER_SLACK_SECONDS = 1;
const NO_RING: Rang = { rang: false, pushed: 0 };

/** Plans the call the person asked for. The route rings it after its reply. */
export const createCall = (deps: Deps, actor: Actor, input: CreateCall): Promise<CallCreated> =>
  change(deps, actor, (doc, ctx) => {
    const { doc: next, result } = askForCall(doc, ctx, input);
    return { doc: next, result: { call: callCard(next, result, ctx.now)! } };
  });

/**
 * The call that rings or runs. A ring that got lost on the way starts here, once somebody looks, unless `canRing` is
 * false because the page would not show it.
 */
export const getActive = (deps: Deps, actor: Actor, { canRing = true } = {}): Promise<ActiveCall> =>
  change(deps, actor, (doc, ctx) => {
    const next = canRing ? claimLostCall(doc, ctx) : doc;
    const call = activeCall(next);
    return { doc: next, result: { call: call ? callCard(next, call, ctx.now) : null, urgentCallId: urgentCallId(next, ctx.now) } };
  });

/**
 * Rings a call that is due. It is saved as ringing before any push goes out: a crash in between loses one ring,
 * while the other order could ring twice.
 */
export async function ringNow(deps: Deps, actor: Actor, callId: Id): Promise<Rang> {
  let devices: Device[];
  try {
    devices = await change(deps, actor, (doc, ctx) => {
      // The person may have asked again for a later time. Then a later ring is on its way.
      const isEarly = doc.calls.some((call) => call.id === callId && call.dueAt > addSeconds(ctx.now, TIMER_SLACK_SECONDS));
      if (isEarly) throw new DomainError("CALL_CLOSED", { reason: "not_due" });
      return { doc: claimCall(doc, ctx, callId).doc, result: doc.devices };
    });
  } catch (error) {
    const cannotRing = error instanceof DomainError && ["CALL_CLOSED", "CALL_BUSY", "NOT_FOUND"].includes(error.code);
    if (cannotRing) return NO_RING;
    throw error;
  }

  const message = { title: "Coach is calling", body: "Tap to answer.", navigate: `${deps.appOrigin}/app/live?call=${callId}`, tag: callId };
  const results = await Promise.all(devices.map(async ({ id, endpoint, keys }): Promise<PushResult> => ({
    deviceId: id, endpoint, status: await deps.push.send({ endpoint, keys }, message),
  })));
  if (results.length > 0) {
    await change(deps, actor, (doc, ctx) => ({ doc: applyPushResults(doc, ctx.now, results), result: null }));
  }
  return { rang: true, pushed: results.filter(({ status }) => status >= 200 && status < 300).length };
}

const sleep = (seconds: number) => new Promise<void>((resolve) => setTimeout(resolve, seconds * 1000));

/** Waits, then rings. For work after a reply, so it runs as the system and not as the person. */
export async function ringAfter(deps: Deps, userId: Id, callId: Id, seconds: number, wait = sleep): Promise<Rang> {
  await wait(seconds);
  return ringNow(deps, { kind: "system", userId, reason: "ring" }, callId);
}
