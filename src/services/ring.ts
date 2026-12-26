import type { ActiveCall, CallCreated, CreateCall } from "@/contracts/calls";
import { askForCall, claimCall, claimLostCall } from "@/domain/calls";
import { newTake } from "@/domain/demo";
import { applyPushResults, canBeQuiet, isAppAddress, mayBeSamePhone, type PushResult } from "@/domain/devices";
import { DomainError } from "@/domain/errors";
import { addSeconds, sayClock } from "@/domain/time";
import { claimDue } from "@/domain/timer";
import type { Device, Id } from "@/domain/types";
import type { PushMessage } from "@/ports/push";
import type { Actor, DueStore } from "@/ports/store";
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
    const ready = input.kind === "post_workout" ? newTake(next, result.workoutId) : next;
    return { doc: ready, result: { call: callCard(ready, result, ctx.now)! } };
  });

/**
 * The call that rings or runs. A ring that got lost on the way starts here, once somebody looks, unless `canRing` is
 * false because the page would not show it.
 */
export const getActive = (deps: Deps, actor: Actor, { canRing = true } = {}): Promise<ActiveCall> =>
  change(deps, actor, (doc, ctx) => {
    const next = canRing ? claimLostCall(doc, ctx, deps.hasTimer) : doc;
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

  return { rang: true, pushed: await pushAll(deps, actor, devices, [ringMessage(deps, actor.userId, callId)]) };
}

const ringMessage = ({ appOrigin, callTicket }: Deps, userId: Id, callId: Id): PushMessage => ({
  title: "Coach is calling", body: "Tap to answer.", navigate: `${appOrigin}/app/live?call=${callId}`, tag: callId,
  ...(callTicket && { ring: { ticket: callTicket(userId, callId) } }),
});

/**
 * Ends the ring on the other devices once somebody has answered it or put it off. Which device that was is not known,
 * so all of them hear of it.
 */
export async function endRing(deps: Deps, userId: Id, callId: Id): Promise<{ told: number }> {
  const actor: Actor = { kind: "system", userId, reason: "ring" };
  const devices = await change(deps, actor, (doc) => ({ doc, result: doc.devices.filter(({ endpoint }) => canBeQuiet(endpoint)) }));
  return { told: await pushAll(deps, actor, devices, [{
    title: "The coach has stopped calling", body: "You answered or put it off.", navigate: `${deps.appOrigin}/app/home`, tag: callId, isOver: true,
  }]) };
}

const isTaken = ({ status }: PushResult): boolean => status >= 200 && status < 300;

/**
 * Sends every message to every device, remembers how it went, and returns how many were taken. A phone with our Android
 * app may have a browser that is saved too, and must not ring twice. So Android browsers wait, and get a message only
 * when no app took it.
 */
async function pushAll(deps: Deps, actor: Actor, devices: Device[], messages: PushMessage[]): Promise<number> {
  const send = (message: PushMessage, to: Device[]) => Promise.all(to.map(async ({ id, endpoint, keys }): Promise<PushResult> => ({
    deviceId: id, endpoint, status: await deps.push.send({ endpoint, keys }, message),
  })));
  const waiting = devices.some(({ endpoint }) => isAppAddress(endpoint)) ? devices.filter(mayBeSamePhone) : [];
  const results = (await Promise.all(messages.map(async (message) => {
    const first = await send(message, devices.filter((device) => !waiting.includes(device)));
    const hasApp = first.some((result) => isAppAddress(result.endpoint) && isTaken(result));
    return hasApp ? first : [...first, ...await send(message, waiting)];
  }))).flat();
  if (results.length > 0) {
    await change(deps, actor, (doc, ctx) => ({ doc: applyPushResults(doc, ctx.now, results), result: null }));
  }
  return results.filter(isTaken).length;
}

const DUE_AT_ONCE = 50;
const SIDE_BY_SIDE = 10;

export interface RangDue { users: number; rang: number; /** How many pushes a device took, for rings and reminders. */ pushed: number; reminded: number; missed: number; failed: number }

/** Rings and reminds everybody whose time has come. The trouble of one person goes to `onError` and stops nobody else. `onRing` hears of each ring at once. */
export async function ringDue(deps: Deps & { due: DueStore }, onError: (error: unknown) => void, onRing: (userId: Id, callId: Id) => void = () => {}): Promise<RangDue> {
  const waiting = await deps.due.dueUsers(deps.clock(), DUE_AT_ONCE);
  const sum: RangDue = { users: waiting.length, rang: 0, pushed: 0, reminded: 0, missed: 0, failed: 0 };
  const next = async (): Promise<void> => {
    for (let userId = waiting.shift(); userId !== undefined; userId = waiting.shift()) {
      try {
        const done = await ringOne(deps, userId, onRing);
        sum.rang += done.rang;
        sum.pushed += done.pushed;
        sum.reminded += done.reminded;
        sum.missed += done.missed;
      } catch (error) {
        // Somebody who has just deleted everything is no trouble.
        if (error instanceof DomainError && error.code === "NOT_FOUND") continue;
        sum.failed += 1;
        onError(error);
      }
    }
  };
  await Promise.all(Array.from({ length: SIDE_BY_SIDE }, next));
  return sum;
}

/** Saved before any push goes out, as in `ringNow`. Of two runs at once, the slower one finds nothing left to ring. */
async function ringOne(deps: Deps, userId: Id, onRing: (userId: Id, callId: Id) => void): Promise<Omit<RangDue, "users" | "failed">> {
  const actor: Actor = { kind: "system", userId, reason: "timer" };
  const { messages, devices, ringId, ...done } = await change(deps, actor, (doc, ctx, before) => {
    const { doc: next, result: { ring, reminders } } = claimDue(doc, ctx);
    const wasMissed = new Set(before.calls.filter(({ state }) => state === "missed").map(({ id }) => id));
    return { doc: next, result: {
      messages: [
        ...(ring ? [ringMessage(deps, userId, ring.id)] : []),
        ...reminders.flatMap(({ id, workoutId }): PushMessage[] => {
          const workout = doc.workouts.find((item) => item.id === workoutId);
          if (!workout || !doc.profile) return [];
          const time = sayClock(workout.startAt, doc.profile.timeZone);
          return [{ title: `Workout at ${time}`, body: "Tap to see your moves.", navigate: `${deps.appOrigin}/app/live`, tag: id }];
        }),
      ],
      devices: doc.devices, ringId: ring?.id, rang: ring ? 1 : 0, reminded: reminders.length,
      missed: next.calls.filter(({ id, state }) => state === "missed" && !wasMissed.has(id)).length,
    } };
  });
  if (ringId) onRing(userId, ringId);
  return { ...done, pushed: messages.length > 0 ? await pushAll(deps, actor, devices, messages) : 0 };
}

const sleep = (seconds: number) => new Promise<void>((resolve) => setTimeout(resolve, seconds * 1000));

/** Waits, then rings. For work after a reply, so it runs as the system and not as the person. */
export async function ringAfter(deps: Deps, userId: Id, callId: Id, seconds: number, wait = sleep): Promise<Rang> {
  await wait(seconds);
  return ringNow(deps, { kind: "system", userId, reason: "ring" }, callId);
}
