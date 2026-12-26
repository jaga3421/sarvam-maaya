import type { DeviceRemoval, DeviceRequest, DeviceSaved, DeviceStates } from "@/contracts/devices";
import { NO_KEYS, removeDevice as remove, saveDevice as save } from "@/domain/devices";
import type { Actor } from "@/ports/store";
import { change, type Deps } from "./deps";

export const saveDevice = (deps: Deps, actor: Actor, input: DeviceRequest): Promise<Omit<DeviceSaved, "owner">> =>
  change(deps, actor, (doc, ctx) => save(doc, ctx, { keys: NO_KEYS, ...input }));

/** Removing a device that is not there is fine. */
export const removeDevice = (deps: Deps, actor: Actor, { endpoint }: DeviceRemoval): Promise<void> =>
  change(deps, actor, (doc) => ({ doc: remove(doc, endpoint), result: undefined }));

export const removeAllDevices = (deps: Deps, actor: Actor): Promise<void> =>
  change(deps, actor, (doc) => ({ doc: doc.devices.length > 0 ? { ...doc, devices: [] } : doc, result: undefined }));

export const getDevices = (deps: Deps, actor: Actor): Promise<Pick<DeviceStates, "devices">> =>
  change(deps, actor, (doc) => ({
    doc, result: { devices: doc.devices.map(({ platform, lastStatus, lastOkAt, failures }) => ({ platform, lastStatus, lastOkAt, failures })) },
  }));
