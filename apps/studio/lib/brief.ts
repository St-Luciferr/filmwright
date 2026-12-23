/**
 * A length the prompt itself states ("Duration: 30 seconds", "a 30-second
 * reel"), when it states one. A pasted storyboard often does, and a Length
 * setting left at another number fails the duration check on every attempt.
 */
export function statedSeconds(prompt: string, max = 180): number | undefined {
  const m =
    /\b(?:duration|length)[*_]*\s*[:=\-–—]?[*_]*\s*(?:of\s+|about\s+|~)?(\d{1,4})\s*(?:s|secs?|seconds?)\b/i.exec(prompt) ??
    /\b(\d{1,4})[\s-]*(?:second|sec)s?[\s-]+(?:video|reel|clip|short|promo|ad|spot|episode)\b/i.exec(prompt);
  const n = m ? Number(m[1]) : NaN;
  return n >= 5 && n <= max ? n : undefined;
}
