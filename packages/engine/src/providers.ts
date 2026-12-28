/**
 * The media providers a run may use.
 *
 * Every entry is free at the point of use and needs no account, no API key and
 * no subscription. That is the entry requirement for this file, not a
 * nice-to-have: the agent is told that these are the only media sources that
 * exist on this machine, so anything listed here is something it will try, and
 * anything absent is something it will not go looking for.
 *
 * Deliberately excluded, and named in the prompt as forbidden: HeyGen (the
 * skills' default path — needs a subscription), ElevenLabs, Lyria, and the
 * `codex` image upsell (needs a ChatGPT plan). A run that shells out to one of
 * those burns turns discovering it has no credential, which is exactly what
 * happened before this catalog existed.
 */

export const MEDIA_KINDS = ["voice", "music", "image", "video"] as const;
export type MediaKind = (typeof MEDIA_KINDS)[number];

export type Provider = {
  id: string;
  label: string;
  /** One line, shown under the picker in the studio. */
  hint: string;
  /** Whether the provider needs the network at authoring time. */
  network: boolean;
  /**
   * What the agent is told to run. Injected verbatim into the prompt, so it
   * must be a complete, copy-pasteable command.
   */
  recipe: string;
  /** Attribution obligation, when the source is Creative Commons. */
  attribution?: string;
};

/**
 * `<ROOT>` is substituted for the repo's absolute path when the recipe is
 * rendered into a prompt — the agent's cwd is the project directory, so a
 * relative path to the helper would not resolve.
 */
const HELPER = "node <ROOT>/scripts/free-media.mjs";

export const PROVIDERS: Record<MediaKind, Provider[]> = {
  voice: [
    {
      id: "kokoro",
      label: "Kokoro (local, on-device)",
      hint: "Kokoro-82M runs on this machine. Free, offline, 36 voices, Hindi included.",
      network: false,
      recipe: `${HELPER} voice --text "<line as it should be said>" --out assets/voice/01.wav --voice <voiceId> --speed 1.0 --frame 1 --caption "<line as it should read>"
\`--frame N\` also writes the line's caption word timings into audio_meta.json
(transcribed locally, then aligned to the text), so do not transcribe or patch
words yourself. Pass \`--caption\` when the spoken text is phonetic — "S-Q-L",
"thirty-five thousand", "example dot com" — so captions read "SQL", "35,000",
"example.com"; omit it when the two are the same.
Leave \`--speed\` at 1.0: every voice is already set to a good pace. Never slow a whole
video down to sound calm or to fill time, because it goes flat; one line may go from
0.95 to 1.1. In an English line, \`[0.3]\` is a pause in seconds and \`*word*\` stresses
a word. A short pause suits a question or a new term. Stress a word only where the
meaning turns on it, in about one line in five: more than that sounds acted.
Voices, by the first letter of the id — US English (a), UK English (b), Hindi (h),
Spanish (e), French (f), Japanese (j), Mandarin (z); the second is f or m:
af_heart, af_nova, af_sky, af_alloy, af_aoede, af_bella, af_jessica, af_kore,
af_nicole, af_river, af_sarah, am_adam, am_michael, am_echo, am_eric, am_fenrir,
am_liam, am_onyx, am_puck, am_santa, bf_emma, bf_isabella, bf_alice, bf_lily,
bm_george, bm_daniel, bm_fable, bm_lewis, hf_alpha, hf_beta, hm_omega, hm_psi,
ef_dora, ff_siwis, jf_alpha, zf_xiaobei. A Hindi voice reads Devanagari.
jf_alpha misreads kanji: give it \`--text\` in kana and the normal spelling in \`--caption\`. Use ONE voice for the whole
piece. First call downloads the model (slow); later calls are fast.`,
    },
    {
      id: "edge",
      label: "Edge voices (online, opt-in)",
      hint: "Microsoft Edge read-aloud voices: no account, Nepali and Hindi included. Unofficial online endpoint, with no clear permission for commercial videos — needs `npm run setup -- --with-edge` and can break without notice.",
      network: true,
      recipe: `${HELPER} voice --provider edge --text "<line as it should be said>" --out assets/voice/01.wav --voice <voiceId> --speed 1.0 --frame 1 --caption "<line as it should read>"
Edge reports its own word timings, and \`--frame N\` writes them into
audio_meta.json aligned to \`--caption\` (or \`--text\`), so do not transcribe or patch
words yourself. Write the lines in the voice's language — a Nepali voice reads
Devanagari. Use ONE voice for the whole piece. If Edge fails (it is an online
service), say so and fall back to Kokoro rather than any paid voice.`,
    },
    {
      id: "none",
      label: "No voiceover",
      hint: "Carry the message with type and motion. Captions still work.",
      network: false,
      recipe: "Do not generate any voiceover. Carry the script visually.",
    },
  ],

  music: [
    {
      id: "incompetech",
      label: "Music library (Kevin MacLeod)",
      hint: "About 1,400 finished tracks chosen by mood and instrument. Fine for commercial use, with a credit line, which is written for you.",
      network: true,
      recipe: `${HELPER} music --intent "<mood and instruments, e.g. calm warm piano, no drums>" --seconds <n> --out assets/bgm/track.wav --provider incompetech
Moods and instruments work best: "upbeat bright ukulele", "dark suspenseful strings".`,
      attribution: "CC BY 4.0: requires a credit line. The helper records one automatically.",
    },
    {
      id: "musicgen",
      label: "MusicGen (local, on-device)",
      hint: "facebook/musicgen-small via torch. Free and offline, but slow on CPU (minutes, sometimes far longer), and its weights are licensed non-commercial — avoid for promo work.",
      network: false,
      recipe: `${HELPER} music --intent "<mood, instrumentation, tempo, no vocals>" --seconds <n> --out assets/bgm/track.wav --provider musicgen
Generates in ~15s chunks and loops/trims to length. Budget several minutes on
CPU. Original output, so nothing to attribute.`,
    },
    {
      id: "openverse",
      label: "Openverse (Creative Commons)",
      hint: "Creative Commons tracks from many sites. Fewer finished pieces, and it has a daily limit. Must be credited.",
      network: true,
      recipe: `${HELPER} music --intent "<mood/genre keywords>" --seconds <n> --out assets/bgm/track.wav --provider openverse
Searches only commercially-usable, modifiable licences.`,
      attribution: "CC-BY tracks require a credit line. The helper records one automatically.",
    },
    {
      id: "none",
      label: "No music bed",
      hint: "Silence under the narration, or SFX only.",
      network: false,
      recipe: "Do not add a music bed.",
    },
  ],

  image: [
    {
      id: "pollinations",
      label: "Pollinations (AI-generated, degraded)",
      hint: "Free text-to-image, no key — but the anonymous tier now serves one model, stamps a visible watermark even with nologo, allows one request per 15 s, and is marked deprecated. AI stills, not real photographs.",
      network: true,
      recipe: `${HELPER} image --intent "<full photographic prompt>" --out assets/images/f01-name.jpg --provider pollinations --width 768 --height 1024
Seeded from the intent, so the same prompt returns the same image on a re-run.
State plainly in your summary that the people are AI-generated, not licensed
stock — it is a usage-rights fact the client needs. The anonymous tier puts a
small "pollinations.ai" watermark in the bottom-right corner: crop or cover it,
or switch to --provider openverse.`,
    },
    {
      id: "openverse",
      label: "Openverse (real CC photos)",
      hint: "Genuine photographs under Creative Commons. Real people and places, at the cost of taking what exists rather than what you described.",
      network: true,
      recipe: `${HELPER} image --intent "<search keywords, not a prose prompt>" --out assets/images/f01-name.jpg --provider openverse
Keyword search, so phrase it as you would a stock-library query. Only
commercially-usable, modifiable licences are searched.`,
      attribution: "CC-BY images require a credit line. The helper records one automatically.",
    },
    {
      id: "none",
      label: "No photographic imagery",
      hint: "Type, shape and motion only.",
      network: false,
      recipe: "Do not source photographic imagery. Build every frame from type, vector shapes and motion.",
    },
  ],

  video: [
    {
      id: "stills",
      label: "Animated stills (no footage)",
      hint: "The reliable default. Source stills, then move the camera over them — push-in, drift, parallax. Reads as motion, costs nothing, never fails.",
      network: false,
      recipe: `Do not download or generate footage. Source stills with the image provider
above, then give each one a seek-safe camera move with the
\`hyperframes-keyframes\` skill (push-in, Ken Burns drift, parallax layers).
This is a deliberate choice, not a fallback — say so if the brief asked for
live action.`,
    },
    {
      id: "wikimedia",
      label: "Wikimedia Commons (real CC footage)",
      hint: "Actual live-action clips under Creative Commons. Free and real, but documentary-grade — expect to hunt, and expect misses.",
      network: true,
      recipe: `${HELPER} footage --intent "<search keywords>" --out assets/video/f01-name.mp4 --provider wikimedia --seconds <n>
Downloads a CC clip and transcodes it to h264 mp4, trimmed to length. Inspect
what comes back before committing to it — Commons footage is uneven, and a
wrong-looking clip is worse than a well-moved still. If nothing fits, fall back
to animated stills and say why.`,
      attribution: "CC-BY / CC-BY-SA clips require a credit line. The helper records one automatically.",
    },
    {
      id: "archive",
      label: "NASA & Prelinger (public-domain footage)",
      hint: "Real public-domain footage from the Internet Archive's NASA and Prelinger collections: space, science, Earth from orbit, and vintage film. Narrow, but rights-safe.",
      network: true,
      recipe: `${HELPER} footage --intent "<search keywords>" --out assets/video/f01-name.mp4 --provider archive --seconds <n>
Searches only NASA and the Prelinger Archives — an open Archive search returns
uploader-claimed licences, which are not safe. Good for space, science, Earth
and archival film; anything else will miss, so fall back to animated stills and
say why. Inspect the clip before committing to it.`,
      attribution: "Public domain — no credit required. The helper records the source anyway.",
    },
    {
      id: "none",
      label: "No video footage",
      hint: "Same as animated stills, without the instruction to add camera moves.",
      network: false,
      recipe: "Do not use video footage.",
    },
  ],
};

export type MediaProviders = {
  voice: string;
  music: string;
  image: string;
  video: string;
  /** Voice id within the voice provider (kokoro or edge). */
  voiceId?: string;
  /** "natural" reads as the voice model does by itself. Unset, an English line gets a wider melody. */
  delivery?: "natural";
};

/** The on-device voices, kept together by accent: the picker heads each run of them. */
export const KOKORO_VOICES = [
  { id: "af_heart", label: "Heart — warm US female" },
  { id: "af_nova", label: "Nova — bright US female" },
  { id: "af_sky", label: "Sky — soft US female" },
  { id: "af_alloy", label: "Alloy — US female" },
  { id: "af_aoede", label: "Aoede — US female" },
  { id: "af_bella", label: "Bella — US female" },
  { id: "af_jessica", label: "Jessica — US female" },
  { id: "af_kore", label: "Kore — US female" },
  { id: "af_nicole", label: "Nicole — US female" },
  { id: "af_river", label: "River — US female" },
  { id: "af_sarah", label: "Sarah — US female" },
  { id: "am_adam", label: "Adam — steady US male" },
  { id: "am_michael", label: "Michael — deep US male" },
  { id: "am_echo", label: "Echo — US male" },
  { id: "am_eric", label: "Eric — US male" },
  { id: "am_fenrir", label: "Fenrir — US male" },
  { id: "am_liam", label: "Liam — US male" },
  { id: "am_onyx", label: "Onyx — US male" },
  { id: "am_puck", label: "Puck — US male" },
  { id: "am_santa", label: "Santa — US male" },
  { id: "bf_emma", label: "Emma — UK female" },
  { id: "bf_isabella", label: "Isabella — UK female" },
  { id: "bf_alice", label: "Alice — UK female" },
  { id: "bf_lily", label: "Lily — UK female" },
  { id: "bm_george", label: "George — UK male" },
  { id: "bm_daniel", label: "Daniel — UK male" },
  { id: "bm_fable", label: "Fable — UK male" },
  { id: "bm_lewis", label: "Lewis — UK male" },
  { id: "hf_alpha", label: "Alpha — Hindi female" },
  { id: "hf_beta", label: "Beta — Hindi female" },
  { id: "hm_omega", label: "Omega — Hindi male" },
  { id: "hm_psi", label: "Psi — Hindi male" },
  { id: "ef_dora", label: "Dora — Spanish female" },
  { id: "ff_siwis", label: "Siwis — French female" },
  { id: "jf_alpha", label: "Alpha — Japanese female" },
  { id: "zf_xiaobei", label: "Xiaobei — Mandarin female" },
] as const;

/**
 * A short list of Edge voices, led by the ones Kokoro cannot do. Any Edge
 * voice name works from the command line; these are what the studio offers.
 */
export const EDGE_VOICES = [
  { id: "ne-NP-HemkalaNeural", label: "Hemkala — Nepali female" },
  { id: "ne-NP-SagarNeural", label: "Sagar — Nepali male" },
  { id: "hi-IN-SwaraNeural", label: "Swara — Hindi female" },
  { id: "hi-IN-MadhurNeural", label: "Madhur — Hindi male" },
  { id: "en-IN-NeerjaNeural", label: "Neerja — Indian English female" },
  { id: "en-IN-PrabhatNeural", label: "Prabhat — Indian English male" },
  { id: "en-US-AriaNeural", label: "Aria — US female" },
  { id: "en-US-GuyNeural", label: "Guy — US male" },
  { id: "en-GB-SoniaNeural", label: "Sonia — UK female" },
] as const;

/** The voices each voice provider offers, and the one it starts on. */
export const VOICES: Record<string, { voices: readonly { id: string; label: string }[]; fallback: string }> = {
  kokoro: { voices: KOKORO_VOICES, fallback: "af_heart" },
  edge: { voices: EDGE_VOICES, fallback: "ne-NP-HemkalaNeural" },
};

/** Whether any provider offers this voice id. */
export const knownVoice = (id: string): boolean =>
  Object.values(VOICES).some((v) => v.voices.some((x) => x.id === id));

/** The language a voice speaks: Edge ids say it, Kokoro's begin with a letter for it. */
export const voiceLanguage = (id: string): string =>
  /^[a-z]{2}-/.test(id)
    ? id.slice(0, 2)
    : (({ a: "en", b: "en", e: "es", f: "fr", h: "hi", j: "ja", z: "zh" }) as Record<string, string>)[id[0] ?? ""] ?? "en";

const ACCENTS: Record<string, string> = {
  a: "US English",
  b: "UK English",
  e: "Spanish",
  f: "French",
  h: "Hindi",
  j: "Japanese",
  z: "Mandarin",
  "en-US": "US English",
  "en-GB": "UK English",
  "en-IN": "Indian English",
  "hi-IN": "Hindi",
  "ne-NP": "Nepali",
};

/** The heading a voice is listed under: its language, and for English its accent. */
export const voiceAccent = (id: string): string =>
  ACCENTS[/^[a-z]{2}-[A-Z]{2}/.exec(id)?.[0] ?? id[0] ?? ""] ?? "Other";

/** A voice that speaks a language, on this computer when there is one. Null when none does. */
export function voiceFor(language: string): { voice: string; voiceId: string } | null {
  for (const [voice, { voices }] of Object.entries(VOICES)) {
    const found = voices.find((v) => voiceLanguage(v.id) === language.slice(0, 2).toLowerCase());
    if (found) return { voice, voiceId: found.id };
  }
  return null;
}

/** The label of a voice id, or the id itself. */
export const voiceLabel = (id: string): string =>
  Object.values(VOICES)
    .flatMap((v) => v.voices)
    .find((x) => x.id === id)?.label ?? id;

/**
 * Defaults, chosen from measurement rather than ambition.
 *
 * Music: a composer's library, tagged by mood. Openverse's anonymous allowance
 * runs out for the rest of the day, and MusicGen-small's weights are CC-BY-NC (a
 * problem for promo work) and on this CPU it took minutes per bed — one run
 * waited 20 minutes for nothing. Image: Openverse, not Pollinations, whose
 * anonymous tier now serves one model with a visible watermark.
 */
export const DEFAULT_PROVIDERS: MediaProviders = {
  voice: "kokoro",
  music: "incompetech",
  image: "openverse",
  video: "stills",
  voiceId: "af_heart",
};

export const findProvider = (kind: MediaKind, id: string): Provider | undefined =>
  PROVIDERS[kind].find((p) => p.id === id);

/**
 * Fill in anything a spec left out. Jobs created before this catalog existed
 * have no `providers` at all, and they still have to run.
 */
export function resolveProviders(p?: Partial<MediaProviders>): MediaProviders {
  const pick = (kind: MediaKind, id: string | undefined): string =>
    id && findProvider(kind, id) ? id : DEFAULT_PROVIDERS[kind];
  const voice = pick("voice", p?.voice);
  return {
    voice,
    music: pick("music", p?.music),
    image: pick("image", p?.image),
    video: pick("video", p?.video),
    voiceId: VOICES[voice]
      ? (VOICES[voice]!.voices.find((v) => v.id === p?.voiceId)?.id ?? VOICES[voice]!.fallback)
      : undefined,
    ...(voice === "kokoro" && p?.delivery === "natural" ? { delivery: "natural" as const } : {}),
  };
}
