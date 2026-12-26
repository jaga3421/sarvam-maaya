import type { Ctx } from './ctx';
import type { Device, Id, Instant, UserDoc } from './types';

const PUSH_HOSTS = ['fcm.googleapis.com', 'push.services.mozilla.com', 'push.apple.com', 'notify.windows.com'];
const MAX_ADDRESS_LENGTH = 1000;
const MAX_FAILURES = 5;
/** Every ring goes to every device, so an old one makes room for a new one. */
const MAX_DEVICES = 10;

/** Whether an address belongs to a known push service. Checked when it is saved and again before every push. */
export function isPushAddress(address: string): boolean {
  if (address.length > MAX_ADDRESS_LENGTH || !URL.canParse(address)) return false;
  const { protocol, hostname, port, username, password } = new URL(address);
  return protocol === 'https:' && !port && !username && !password
    && PUSH_HOSTS.some((host) => hostname === host || hostname.endsWith(`.${host}`));
}

const APP = 'fcm:';
/** The address of our Android app: the token that Firebase gave it, with this mark in front. */
export const isAppAddress = (address: string): boolean => address.length <= MAX_ADDRESS_LENGTH && /^fcm:[\w:-]{20,}$/.test(address);
/** The token alone, as Firebase wants it. */
export const tokenOf = (address: string): string => address.slice(APP.length);
/** Firebase encrypts in its own way, so such a device has none. The database wants both names. */
export const NO_KEYS: Device['keys'] = { p256dh: '', auth: '' };

/** Whether a browser on this device would be a second one on a phone that has our Android app. There is no way to be sure. */
export const mayBeSamePhone = ({ endpoint, platform }: Pick<Device, 'endpoint' | 'platform'>): boolean => platform === 'android' && !isAppAddress(endpoint);
/** Apple takes the address away after pushes that show nothing new, so such a device hears only of rings. */
export const canBeQuiet = (address: string): boolean => new URL(address).hostname !== 'web.push.apple.com';

/** Adds a device, or brings the one with the same address up to date. */
export function saveDevice(
  doc: UserDoc, ctx: Ctx, sent: Pick<Device, 'endpoint' | 'keys' | 'platform'>,
): { doc: UserDoc; result: { id: Id } } {
  const known = doc.devices.find((device) => device.endpoint === sent.endpoint);
  if (!known) {
    const device: Device = { ...sent, id: ctx.newId(), createdAt: ctx.now, failures: 0 };
    return { doc: { ...doc, devices: [...doc.devices, device].slice(-MAX_DEVICES) }, result: { id: device.id } };
  }
  const isSame = known.keys.p256dh === sent.keys.p256dh && known.keys.auth === sent.keys.auth && known.platform === sent.platform;
  if (isSame) return { doc, result: { id: known.id } };
  const devices = doc.devices.map((device) => device === known ? { ...known, ...sent, failures: 0 } : device);
  return { doc: { ...doc, devices }, result: { id: known.id } };
}

export function removeDevice(doc: UserDoc, endpoint: string): UserDoc {
  const devices = doc.devices.filter((device) => device.endpoint !== endpoint);
  return devices.length === doc.devices.length ? doc : { ...doc, devices };
}

export interface PushResult { deviceId: Id; endpoint: string; /** HTTP status, or 0 when no answer came. */ status: number }

/** Remembers how each push went. Devices that are gone, or that fail too often, are removed. */
export function applyPushResults(doc: UserDoc, now: Instant, results: PushResult[]): UserDoc {
  if (results.length === 0) return doc;
  const devices = doc.devices.flatMap((device): Device[] => {
    const result = results.find((item) => item.deviceId === device.id && item.endpoint === device.endpoint);
    if (!result) return [device];
    const { status } = result;
    if (status >= 200 && status < 300) return [{ ...device, lastOkAt: now, lastStatus: status, failures: 0 }];
    const failures = device.failures + 1;
    return status === 404 || status === 410 || failures >= MAX_FAILURES ? [] : [{ ...device, lastStatus: status, failures }];
  });
  return { ...doc, devices };
}
