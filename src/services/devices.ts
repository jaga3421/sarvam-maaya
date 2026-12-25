import type { DeviceRemoval, DeviceRequest, DeviceSaved } from "@/contracts/devices";
import { removeDevice as remove, saveDevice as save } from "@/domain/devices";
import type { Actor } from "@/ports/store";
import { change, type Deps } from "./deps";

export const saveDevice = (deps: Deps, actor: Actor, input: DeviceRequest): Promise<DeviceSaved> =>
  change(deps, actor, (doc, ctx) => save(doc, ctx, input));

/** Removing a device that is not there is fine. */
export const removeDevice = (deps: Deps, actor: Actor, { endpoint }: DeviceRemoval): Promise<void> =>
  change(deps, actor, (doc) => ({ doc: remove(doc, endpoint), result: undefined }));
