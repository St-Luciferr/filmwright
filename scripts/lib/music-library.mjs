/**
 * Choosing a track from Kevin MacLeod's library (incompetech.com): about 1,400
 * pieces, tagged by feel and instrument, CC BY 4.0. The composer publishes the
 * catalogue as one JSON file, so searching it costs no request.
 */

/** Words people use for a mood, and the catalogue's own words for it. */
const MOODS = {
  Calming: "calm calming soft gentle peaceful quiet soothing meditation sleep tender delicate minimal",
  Relaxed: "relaxed relaxing chill chilled lofi lounge easy laidback cozy warm acoustic ambient minimal",
  Bright: "bright happy cheerful joyful sunny light fresh positive optimistic corporate business commercial ad promo pop tech hopeful",
  Bouncy: "bouncy playful fun cute kids children quirky happy cheerful upbeat jolly",
  Uplifting: "uplifting inspiring inspirational motivational motivation hopeful emotional triumphant proud corporate success celebration wedding",
  Driving: "driving energetic energy fast upbeat powerful sport sports workout gym tech modern edm dance confident",
  Grooving: "groovy grooving groove funk funky hiphop hip-hop beat cool urban stylish jazz disco confident",
  Action: "action chase game gaming sport sports trailer",
  Epic: "epic cinematic heroic grand big orchestral trailer triumphant",
  Intense: "intense tense drama dramatic strong",
  Dark: "dark serious crime noir",
  Somber: "sad somber melancholy melancholic emotional sorrow nostalgic lonely reflective thoughtful",
  Suspenseful: "suspense suspenseful tension tense thriller countdown quiz",
  Mysterious: "mystery mysterious curious wonder science space documentary",
  Mystical: "mystical magical magic dreamy dream fantasy ethereal spiritual meditation ambient",
  Humorous: "funny humorous comedy comic silly quirky",
  Eerie: "eerie creepy spooky ghost halloween",
  Unnerving: "horror scary unnerving disturbing",
  Aggressive: "aggressive angry metal hard",
};

/** Words in a request that say nothing about the sound. */
const FILLER = new Set("a an and the of for with to in on music track song tune background bed instrumental some very slightly piece style feel mood kind like that is it".split(" "));

const words = (text) => String(text ?? "").toLowerCase().match(/[\p{L}\p{N}-]+/gu) ?? [];

export const seconds = (length) => String(length).split(":").reduce((sum, part) => sum * 60 + Number(part), 0);

/** What is wanted and what is not: "soft piano, no drums" wants no drums. */
export function reading(intent) {
  const want = [];
  const avoid = [];
  let not = 0;
  for (const phrase of String(intent).split(/[,;.]/)) {
    not = 0;
    for (const word of words(phrase)) {
      if (word === "no" || word === "without" || word === "not") not = 1;
      else if (!FILLER.has(word)) (not ? avoid : want).push(word);
    }
  }
  return { want, avoid };
}

const same = (a, b) => a === b || `${a}s` === b || a === `${b}s`;

/** The catalogue in order of how well each piece fits. Those that do not fit at all are left out. */
export function rankMusic(pieces, intent, { minSeconds = 0 } = {}) {
  const { want, avoid } = reading(intent);
  const fits = (piece, word) => {
    const feels = words(piece.feel);
    if (feels.some((f) => same(f, word))) return 4;
    const meant = Object.entries(MOODS).filter(([, said]) => said.split(" ").includes(word)).map(([feel]) => feel.toLowerCase());
    const mood = meant.some((m) => feels.includes(m)) ? 3 : 0;
    const played = words(piece.instruments).some((i) => same(i, word)) ? 3 : 0;
    const titled = words(piece.title).some((t) => same(t, word)) ? 2 : 0;
    const told = words(piece.description).some((t) => same(t, word)) ? 1 : 0;
    return Math.max(mood, played) + titled + told;
  };
  const pace = want.includes("slow") ? (b) => (b < 90 ? 1 : b > 125 ? -2 : 0)
    : want.includes("fast") || want.includes("energetic") || want.includes("upbeat") ? (b) => (b > 110 ? 1 : b < 85 ? -2 : 0)
    : () => 0;
  return pieces
    .map((piece, i) => {
      const hit = want.reduce((sum, w) => sum + fits(piece, w), 0);
      const against = avoid.reduce((sum, w) => sum + fits(piece, w), 0);
      const short = seconds(piece.length) < minSeconds ? 2 : 0;
      return { piece, i, score: want.length ? hit && hit + pace(Number(piece.bpm)) - against * 2 - short : 1 };
    })
    .filter((r) => r.score > 0)
    // The catalogue is newest first, which decides between equals.
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .map((r) => r.piece);
}
