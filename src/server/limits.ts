import { type Counted, countToday } from "@/services/daily";
import { addressMark } from "./address";
import { getStores } from "./container";

/** A day for one address. Many people can share one, such as everybody at an event, so these are generous. [TUNE] */
const A_DAY = {
  sessions: 200, voiceLinks: 100, voiceNotes: 150, notes: 300, speeches: 1_500, language: 300, pages: 20, commands: 600, steps: 300,
  talks: 400, talkVoices: 400, forms: 600, formVoices: 900,
};
/** New people in a day, from everywhere. Each one is a document that stays for a month. [TUNE] */
const NEW_PEOPLE_A_DAY = 1_000;
/** Calls that one person may ask for in a day. Planned calls are not counted. [TUNE] */
const RINGS_A_DAY = 40;

const count = (name: string, who: string, most: number): Promise<Counted> => countToday(getStores().rate, name, who, most);

/** Counts one use for the address of this request. Throws RATE_LIMITED over the limit. */
export const countForAddress = (request: Request, what: keyof typeof A_DAY): Promise<Counted> =>
  count(`address-${what}`, addressMark(request), A_DAY[what]);

export const countNewPerson = (): Promise<Counted> => count("sessions", "app", NEW_PEOPLE_A_DAY);

export const countRing = (userId: string): Promise<Counted> => count("ring", userId, RINGS_A_DAY);
