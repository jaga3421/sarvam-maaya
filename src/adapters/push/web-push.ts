import { sendNotification, WebPushError } from "web-push";
import { isPushAddress } from "@/domain/devices";
import type { PushMessage, PushSender } from "@/ports/push";

// Apple refuses a localhost address here. A public address also avoids a personal email.
const SUBJECT = "https://sarvam-maaya.vercel.app";
const TIMEOUT_MS = 8_000;
/** A ring that is later than this is of no use. */
const KEEP_SECONDS = 120;

/** The declarative form, which newer iPhones can show even when our service worker fails. */
export const payloadOf = ({ title, body, navigate, tag, isOver }: PushMessage) => ({
  web_push: 8030, notification: { title, body, lang: "en", navigate, tag, silent: !!isOver },
});

/** The keys are read at the first push, so a missing one is reported by name and is not held against a device. */
export const webPushSender = (keysOf: () => { publicKey: string; privateKey: string }): PushSender => ({
  async send({ endpoint, keys }, message) {
    const { publicKey, privateKey } = keysOf();
    if (!isPushAddress(endpoint)) return 0;
    try {
      const { statusCode } = await sendNotification({ endpoint, keys }, JSON.stringify(payloadOf(message)), {
        vapidDetails: { subject: SUBJECT, publicKey, privateKey },
        TTL: KEEP_SECONDS, urgency: "high", topic: message.tag.replaceAll("-", ""), timeout: TIMEOUT_MS,
      });
      return statusCode;
    } catch (error) {
      return error instanceof WebPushError ? error.statusCode : 0;
    }
  },
});
