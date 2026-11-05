interface VoiceLike {
  lang: string;
  name: string;
  default: boolean;
}

function normalize(lang: string): string {
  return lang.toLowerCase().replace("_", "-");
}

/** Prefer en-US; fall back to any other English voice; otherwise null. */
export function pickEnglishVoice<V extends VoiceLike>(voices: readonly V[]): V | null {
  const english = voices.filter((voice) => normalize(voice.lang).startsWith("en"));
  const exact = english.filter((voice) => normalize(voice.lang) === "en-us");
  const pool = exact.length > 0 ? exact : english;
  return pool.find((voice) => voice.default) ?? pool[0] ?? null;
}
