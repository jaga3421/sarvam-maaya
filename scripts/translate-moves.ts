import { writeFile } from "node:fs/promises";
import { sarvamTranslate } from "@/adapters/sarvam/translate";
import { hideNames, OWN, OWN_LANGUAGES, type OwnLanguage, type OwnTexts, problemWith, showNames, TEXTS } from "@/domain/library/own-language";
import { PLAIN } from "./plain-english";

/** Under the limit of the account, which everybody here shares. */
const PAUSE_MS = 1_500;

/** Taken out again: we only need the polite verb that comes with it. */
const PLEASE = /^(தயவுசெய்து|தயவு செய்து|कृपया|దయచేసి|ದಯವಿಟ್ಟು|ദയവായി|ദയവുചെയ്ത്)[\s,]+/u;
const plain = (text: string): string => PLAIN[text] ?? text;

interface Tools {
  translate: (text: string, language: string) => Promise<string>;
  pause: () => Promise<unknown>;
  print: (line: string) => void;
}

/** Fills in what is missing in one language and drops what is no longer used. What is there already stays as it is. */
export async function fillIn(code: OwnLanguage, old: OwnTexts, { translate, pause, print }: Tools): Promise<OwnTexts> {
  const fresh = new Map<string, string>();
  const ask = async (texts: readonly string[]): Promise<string[]> => {
    await pause();
    const reply = await translate(texts.map(hideNames).join("\n"), code).catch(() => "");
    const lines = reply.normalize("NFC").trim().split(/\n+/).map((line) => line.trim().replace(PLEASE, ""));
    // Our texts about a mistake have no full stop, and the page adds it.
    return lines.length !== texts.length ? [] : lines.map((line, i) => showNames(/[.!?]$/.test(texts[i]!) ? line : line.replace(/\s*[.।]$/, ""), texts[i]!));
  };
  for (const group of TEXTS) {
    const missing = [...new Set(group)].filter((text) => !old.texts[text] && !fresh.has(text));
    if (missing.length === 0) continue;
    const together = await ask(missing.map(plain));
    for (const [i, text] of missing.entries()) {
      const source = plain(text);
      let own = together[i] ?? "";
      // Alone, and with a "Please" that makes the reply polite, it often comes out right.
      for (const other of [source, `Please ${source[0]!.toLowerCase()}${source.slice(1)}`]) {
        if (problemWith(own, source, code)) [own = ""] = await ask([other]);
      }
      const problem = problemWith(own, source, code);
      if (problem) print(`${code}: stays in English (${problem}): ${text} | ${own}`);
      else fresh.set(text, own);
    }
  }
  const texts = Object.fromEntries([...new Set(TEXTS.flat())].flatMap((text) => {
    const own = old.texts[text] ?? fresh.get(text);
    return own ? [[text, own]] : [];
  }));
  print(`${code}: ${fresh.size} new, ${Object.keys(texts).length} of ${new Set(TEXTS.flat()).size} there`);
  return { isChecked: old.isChecked && fresh.size === 0, texts };
}

/** `pnpm translate:moves`: real requests, but only for texts that are new or changed. Read what it wrote before a commit. */
export async function main(env: Record<string, string | undefined>): Promise<number> {
  const key = env.SARVAM_API_KEY?.trim() || env.sarvam_key?.trim();
  if (!key) {
    console.log("Translate is not set up.");
    return 1;
  }
  const tools: Tools = { translate: sarvamTranslate(key), pause: () => new Promise((resolve) => setTimeout(resolve, PAUSE_MS)), print: console.log };
  for (const code of OWN_LANGUAGES) {
    const next = await fillIn(code, OWN[code], tools);
    await writeFile(`src/domain/library/own/${code}.json`, `${JSON.stringify(next, null, 2)}\n`);
  }
  return 0;
}
