import { DeviceRemoval, DeviceRequest } from "@/contracts/devices";
import { getDeps } from "@/server/container";
import { empty, json, route } from "@/server/http";
import { getDevices, removeDevice, saveDevice } from "@/services/devices";

const name = "/api/v1/devices";

/** For the test page, which shows what the push service answered while the phone was locked. */
export const GET = route({ name, signedIn: true }, async ({ actor }) => json(await getDevices(getDeps(), actor)));

export const POST = route({ name, signedIn: true, body: DeviceRequest }, async ({ actor, body }) =>
  json(await saveDevice(getDeps(), actor, body)),
);

export const DELETE = route({ name, signedIn: true, body: DeviceRemoval }, async ({ actor, body }) => {
  await removeDevice(getDeps(), actor, body);
  return empty();
});
