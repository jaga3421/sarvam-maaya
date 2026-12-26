import { z } from "zod";
import { isAppAddress, isPushAddress } from "@/domain/devices";
import type { Device, Id } from "@/domain/types";

const endpoint = z.string().refine(isPushAddress);
const key = (bytes: number) => z.string().regex(/^[A-Za-z0-9_-]+={0,2}$/).refine((text) => Math.floor((text.replace(/=+$/, "").length * 3) / 4) === bytes);

const Browser = z.strictObject({
  endpoint,
  /** The browser's public key and its shared secret, in the sizes that Web Push fixes. */
  keys: z.strictObject({ p256dh: key(65), auth: key(16) }),
  platform: z.enum(["ios", "android", "desktop"]),
});
/** Our Android app. It has a Firebase token for an address, and no keys. */
const App = z.strictObject({ endpoint: z.string().refine(isAppAddress), platform: z.literal("android") });

export const DeviceRequest = z.union([Browser, App]);
export type DeviceRequest = z.infer<typeof DeviceRequest>;
/**
 * `owner` stands for the signed-in person and says nothing about them. The browser keeps it beside its push address,
 * and gives the address up when somebody else signs in.
 */
export interface DeviceSaved { id: Id; owner: string }

export const DeviceRemoval = z.strictObject({ endpoint: z.string().max(1000) });
export type DeviceRemoval = z.infer<typeof DeviceRemoval>;

/** How the last push to each device went. Without its address, which works like a key. */
export type DeviceState = Pick<Device, "platform" | "lastStatus" | "lastOkAt" | "failures">;
/** `canRingApp`: this server has the settings for Firebase, so it can ring the Android app. */
export interface DeviceStates { devices: DeviceState[]; owner: string; canRingApp: boolean }
