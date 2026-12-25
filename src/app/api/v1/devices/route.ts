import { DeviceRemoval, DeviceRequest } from "@/contracts/devices";
import { getDeps } from "@/server/container";
import { empty, json, route } from "@/server/http";
import { removeDevice, saveDevice } from "@/services/devices";

const name = "/api/v1/devices";

export const POST = route({ name, signedIn: true, body: DeviceRequest }, async ({ actor, body }) =>
  json(await saveDevice(getDeps(), actor, body)),
);

export const DELETE = route({ name, signedIn: true, body: DeviceRemoval }, async ({ actor, body }) => {
  await removeDevice(getDeps(), actor, body);
  return empty();
});
