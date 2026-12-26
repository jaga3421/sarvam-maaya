import type { CallTicket } from "@/contracts/calls";
import type { LanguageCode } from "@/domain/types";

// Why a call is not live, in one sentence. It always says that this call does not listen, so that nobody talks to it.

type Reason = NonNullable<CallTicket["fallbackReason"]>;
interface Words { daily: string; app_day: string; build: string; live: string; other: string; mic: string; deaf: string; again: string }

/** The languages of the live coach. Every other one gets English. Tamil and Hindi still need the eyes of a speaker. */
const WORDS: Partial<Record<LanguageCode, Words>> & { en: Words } = {
  en: {
    daily: "Your live minutes for today are used up", app_day: "Everybody's live minutes for today are used up",
    build: "The live minutes of this app are used up", live: "Too many live calls are on right now",
    other: "The live coach is not available right now", mic: "No microphone, so tap your answers.",
    deaf: ", so this is the short call: it cannot hear you, so tap your answers.", again: "Try the live call again",
  },
  ta: {
    daily: "இன்னைக்கு உங்க live நிமிஷங்கள் முடிஞ்சிருச்சு", app_day: "இன்னைக்கு எல்லாரோட live நிமிஷங்களும் முடிஞ்சிருச்சு",
    build: "இந்த app-ஓட live நிமிஷங்கள் முடிஞ்சிருச்சு", live: "இப்போ நிறைய live calls நடக்குது",
    other: "Live coach இப்போ வர முடியல", mic: "Microphone இல்ல, அதனால பதிலை tap பண்ணுங்க.",
    deaf: ", அதனால இது short call: நீங்க பேசுறது இதுக்கு கேட்காது, பதிலை tap பண்ணுங்க.", again: "Live call மறுபடியும் try பண்ணுங்க",
  },
  hi: {
    daily: "आज के आपके live मिनट खत्म हो गए हैं", app_day: "आज सबके live मिनट खत्म हो गए हैं",
    build: "इस app के live मिनट खत्म हो गए हैं", live: "अभी बहुत सारे live calls चल रहे हैं",
    other: "Live coach अभी नहीं आ सकता", mic: "Microphone नहीं है, इसलिए जवाब tap कीजिए।",
    deaf: ", इसलिए यह short call है: यह आपको सुन नहीं सकता, जवाब tap कीजिए।", again: "Live call फिर से try कीजिए",
  },
};

const isLimit = (reason: Reason): reason is "daily" | "app_day" | "build" | "live" => ["daily", "app_day", "build", "live"].includes(reason);

/** `again` is null when another try could only end here again: the minutes are used up, or live calls are not set up. */
export function sayNotLive(reason: Reason | undefined, language: LanguageCode): { lang: string; text: string; again: string | null } {
  const lang = WORDS[language] ? language : "en";
  const words = WORDS[lang]!;
  const canTry = reason !== undefined && !["daily", "app_day", "build"].includes(reason);
  const text = reason === "mic" ? words.mic : words[reason && isLimit(reason) ? reason : "other"] + words.deaf;
  return { lang, text, again: canTry ? words.again : null };
}
