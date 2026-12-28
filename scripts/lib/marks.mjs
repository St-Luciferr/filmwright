/**
 * The two marks a voice line may carry: `*word*` is stressed, `[0.4]` is a pause
 * in seconds. `scripts/kokoro.py` reads them; this is the line without them, for
 * captions and for voices that would say them out loud.
 */
const STRESS = /(?<![\w*])\*(\S(?:[^*\n]*\S)?)\*(?![\w*])/g;
const PAUSE = /\s*(?<!\w)\[\d(?:\.\d+)?\]/g;

export const withoutMarks = (text) => text.replace(PAUSE, "").replace(STRESS, "$1").replace(/ {2,}/g, " ").trim();

/** When each sentence of a line begins and ends, from its timed words. */
export function sentenceTimes(words) {
  const out = [];
  let start = null;
  for (const w of words) {
    start ??= w.start;
    if (/[.?!…]["'”’)]*$/.test(w.text)) {
      out.push([start, w.end]);
      start = null;
    }
  }
  if (start !== null) out.push([start, words.at(-1).end]);
  return out;
}
