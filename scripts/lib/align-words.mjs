/**
 * Caption words that read as the script, timed by speech recognition.
 *
 * Kokoro's ONNX build reports no word timings, so captions are timed by
 * transcribing the voice line. The transcript hears the brand wrong ("Nepser"),
 * spells acronyms out ("M E C E E B L") and writes numbers as words; the run
 * that shipped this fixed those by hand in a one-off Python script. So the
 * timings come from the transcript and the words come from the text the person
 * approved — the same correction MoneyPrinterTurbo applies to its Whisper
 * subtitles, done as a token alignment rather than a per-line similarity guess.
 *
 * Alignment is a dynamic programme in which one display word may match a span
 * of one to several transcript words, compared in spoken form: "MECEE-BL"
 * against "M E C E B L", "35,000" against "thirty five thousand",
 * "nepsor.com" against "nepser dot com". A matched word takes the span's times;
 * transcript words matched to nothing widen the word before them; display words
 * matched to nothing share the time of their neighbour.
 */

const ONES = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
  "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

/** An integer as it is said: 35000 → "thirtyfivethousand" (no spaces, for comparison). */
export function numberWords(n) {
  if (!Number.isSafeInteger(n) || n < 0) return String(n);
  if (n < 20) return ONES[n];
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? ONES[n % 10] : "");
  for (const [size, name] of [[1e9, "billion"], [1e6, "million"], [1e3, "thousand"], [100, "hundred"]]) {
    if (n >= size) {
      const rest = n % size;
      return numberWords(Math.floor(n / size)) + name + (rest ? numberWords(rest) : "");
    }
  }
  return String(n);
}

/** A display word reduced to how it sounds, for comparison only. */
export function spoken(word) {
  return word
    .toLowerCase()
    .replace(/(\p{L})\.(?=\p{L})/gu, "$1 dot ")
    .replace(/&/g, " and ")
    .replace(/%/g, " percent ")
    .replace(/@/g, " at ")
    .replace(/(\d),(?=\d{3})/g, "$1")
    .replace(/\d+/g, (d) => (d.length <= 10 ? numberWords(Number(d)) : d))
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, "");
}

const norm = (w) => w.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, "");

/** Similarity of two normalised tokens, 0..1 (1 − normalised Levenshtein). */
export function similarity(a, b) {
  if (a === b) return 1;
  if (!a || !b) return 0;
  const prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return 1 - prev[b.length] / Math.max(a.length, b.length);
}

/** Cost of leaving one word on either side unmatched. */
const GAP = 0.6;
/** Longest run of transcript words one display word may claim (a spelled acronym). */
const MAX_SPAN = 12;
/** Tie-break toward shorter spans. */
const SPAN_STEP = 0.02;

const r3 = (n) => Math.round(n * 1000) / 1000;

/**
 * @param {string} displayText  what the captions should read
 * @param {{text: string, start: number, end: number}[]} heard  transcript words
 * @returns {{text: string, start: number, end: number}[]}
 */
export function alignWords(displayText, heard) {
  // A dash or other bare punctuation rides on the word before it ("papers —").
  const shown = [];
  for (const w of String(displayText).split(/\s+/).filter(Boolean)) {
    if (norm(w)) shown.push(w);
    else if (shown.length) shown[shown.length - 1] += ` ${w}`;
  }
  if (!shown.length || !heard.length) return [];
  const a = shown.map(spoken);
  const b = heard.map((w) => norm(w.text));
  const n = a.length;
  const m = b.length;

  // cost[i][j]: aligning shown[0..i) with heard[0..j). back[i][j]: the step
  // taken — span length k > 0 (shown i-1 owns heard j-k..j-1), 0 for a shown
  // word left unmatched, -1 for a heard word left unmatched.
  const cost = Array.from({ length: n + 1 }, () => new Float64Array(m + 1).fill(Infinity));
  const back = Array.from({ length: n + 1 }, () => new Int16Array(m + 1));
  cost[0][0] = 0;
  for (let i = 0; i <= n; i++) {
    for (let j = 0; j <= m; j++) {
      if (i === 0 && j === 0) continue;
      let best = Infinity;
      let step = 0;
      if (i > 0 && cost[i - 1][j] + GAP < best) (best = cost[i - 1][j] + GAP), (step = 0);
      if (j > 0 && cost[i][j - 1] + GAP < best) (best = cost[i][j - 1] + GAP), (step = -1);
      if (i > 0) {
        let joined = "";
        for (let k = 1; k <= Math.min(MAX_SPAN, j); k++) {
          joined = b[j - k] + joined;
          const c = cost[i - 1][j - k] + (1 - similarity(a[i - 1], joined)) + SPAN_STEP * (k - 1);
          if (c < best) (best = c), (step = k);
        }
      }
      cost[i][j] = best;
      back[i][j] = step;
    }
  }

  // Walk back. Unmatched transcript words widen the matched display word
  // before them, or the first matched one when they lead the line.
  const owns = Array.from({ length: n }, () => []);
  const pending = [];
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    const step = back[i][j];
    if (step > 0) {
      for (let x = j - step; x < j; x++) owns[i - 1].push(x);
      owns[i - 1].push(...pending.splice(0));
      i--, (j -= step);
    } else if (step === 0) {
      i--;
    } else {
      pending.push(j - 1);
      j--;
    }
  }
  const firstOwner = owns.findIndex((o) => o.length);
  if (firstOwner >= 0) owns[firstOwner].push(...pending);

  // Times for anchored words; unanchored ones share their neighbour's span.
  const out = shown.map((text, k) => {
    if (!owns[k].length) return { text, start: null, end: null };
    const idx = owns[k];
    return {
      text,
      start: Math.min(...idx.map((x) => heard[x].start)),
      end: Math.max(...idx.map((x) => heard[x].end)),
    };
  });
  for (let k = 0; k < n; ) {
    if (out[k].start !== null) {
      k++;
      continue;
    }
    let e = k;
    while (e < n && out[e].start === null) e++;
    // Share with the anchored word before the run, or after it at the start.
    const host = k > 0 ? k - 1 : e < n ? e : null;
    if (host === null) {
      // Nothing anchored at all: spread evenly across the transcript.
      const t0 = heard[0].start;
      const t1 = heard[heard.length - 1].end;
      const step = (t1 - t0) / n;
      out.forEach((w, x) => ((w.start = t0 + x * step), (w.end = t0 + (x + 1) * step)));
      break;
    }
    const group = host < k ? [host, ...range(k, e)] : [...range(k, e), host];
    const t0 = out[host].start;
    const step = (out[host].end - t0) / group.length;
    group.forEach((x, g) => ((out[x].start = t0 + g * step), (out[x].end = t0 + (g + 1) * step)));
    k = e;
  }
  return out.map((w) => ({ text: w.text, start: r3(w.start), end: r3(w.end) }));
}

const range = (a, b) => Array.from({ length: b - a }, (_, x) => a + x);
