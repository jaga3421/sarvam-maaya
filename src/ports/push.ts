import type { Device } from '@/domain/types';

/** What a phone may show while it is locked, so never anything about the person or their health. */
export interface PushMessage {
  title: string; body: string;
  /** The full address to open on a tap. */
  navigate: string;
  /** The call's ID. A newer push with the same tag replaces the older one. */
  tag: string;
  /**
   * Set for a ring. The Android app shows it as a phone call. Its ticket lets that app decline this one call, while no
   * page is open and nobody is signed in there.
   */
  ring?: { ticket: string };
  /** Nobody has to react to that ring any more. It takes the place of the ring and makes no sound. */
  isOver?: true;
}

export interface PushSender {
  /** The HTTP status of the push service, or 0 when there was no answer. It does not try again. */
  send(device: Pick<Device, 'endpoint' | 'keys'>, message: PushMessage): Promise<number>;
}
