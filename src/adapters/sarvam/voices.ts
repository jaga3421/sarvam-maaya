const MAAYA = "simran_en_conversation";
/** Maaya has the same voice in every language that this model speaks. Assamese needs a beta access that we do not have. */
export const VOICES: Record<string, string> = Object.fromEntries(
  ["en", "hi", "ta", "te", "bn", "mr", "gu", "kn", "ml", "pa", "or"].map((code) => [`${code}-IN`, MAAYA]),
);
