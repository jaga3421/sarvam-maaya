import type { Device } from '@/domain/types';

/** What a phone may show while it is locked, so never anything about the person or their health. */
export interface PushMessage {
  title: string; body: string;
  /** The full address to open on a tap. */
  navigate: string;
  /** The call's ID. A newer push with the same tag replaces the older one. */
  tag: string;
}

export interface PushSender {
  /** The HTTP status of the push service, or 0 when there was no answer. It does not try again. */
  send(device: Pick<Device, 'endpoint' | 'keys'>, message: PushMessage): Promise<number>;
}
