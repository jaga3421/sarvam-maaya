import { DeviceRemoval, DeviceRequest, type DeviceSaved, type DeviceStates } from "@/contracts/devices";
import { DomainError } from "@/domain/errors";
import { isAppAddress } from "@/domain/devices";
import { canRingApp } from "@/server/config";
import { getDeps } from "@/server/container";
import { empty, json, route } from "@/server/http";
import { ownerOf } from "@/server/session";
import { getDevices, removeDevice, saveDevice } from "@/services/devices";

const name = "/api/v1/devices";

/** How the last pushes went, for the test page, and whose devices they are. */
export const GET = route({ name, signedIn: true }, async ({ actor }) => 
  json({ ...(await getDevices(getDeps(), actor)), owner: ownerOf(actor), canRingApp: canRingApp() } satisfies DeviceStates),
);

export const POST = route({ name, signedIn: true, body: DeviceRequest }, async ({ actor, body }) => {
  // A saved device counts as one that rings on a locked phone, and this one never would.
  if (isAppAddress(body.endpoint) && !canRingApp()) throw new DomainError("FORBIDDEN");
  return json({ ...(await saveDevice(getDeps(), actor, body)), owner: ownerOf(actor) } satisfies DeviceSaved);
});

export const DELETE = route({ name, signedIn: true, body: DeviceRemoval }, async ({ actor, body }) => {
  await removeDevice(getDeps(), actor, body);
  return empty();
});
