/**
 * The parts of a product demo that need no browser: what a steps file may say,
 * and how recorded frames become a timeline.
 */

export const SIZES = {
  phone: { width: 360, height: 640, scale: 3 },
  desktop: { width: 1280, height: 720, scale: 1.5 },
  square: { width: 540, height: 540, scale: 2 },
};

/** Longest recording, after waits are cut. */
export const MAX_SECONDS = 60;
const MAX_STEPS = 40;

const ACTIONS = ["tap", "type", "scroll", "waitFor", "wait", "goto", "press"];
const KEYS = ["Enter", "Tab", "Escape", "ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "Backspace"];

/**
 * Controls a recording must never press, whatever the steps say. It runs on a
 * real account, and these cannot be undone. Matched on the control's own label.
 */
const NEVER =
  /\b(buy|pay|purchase|check ?out|place order|subscribe|unsubscribe|upgrade now|delete|remove account|close account|deactivate|transfer|withdraw|log ?out|sign ?out)\b/i;

export const forbidden = (label) => NEVER.exec(label ?? "")?.[0] ?? null;

const text = (v, max = 300) => typeof v === "string" && v.trim() !== "" && v.length <= max;

/** Check a steps file, returning it with defaults filled in. Throws a plain sentence. */
export function parseSteps(raw) {
  if (!raw || typeof raw !== "object") throw new Error("the steps file must be a JSON object");
  let url;
  try {
    url = new URL(raw.url);
  } catch {
    throw new Error('"url" must be a full address, such as https://example.com/quiz');
  }
  if (!/^https?:$/.test(url.protocol)) throw new Error('"url" must start with http:// or https://');
  const size = raw.size ?? "phone";
  if (!SIZES[size]) throw new Error(`"size" must be one of ${Object.keys(SIZES).join(", ")}`);
  const steps = raw.steps ?? [];
  if (!Array.isArray(steps) || steps.length > MAX_STEPS) throw new Error(`"steps" must be a list of at most ${MAX_STEPS}`);
  steps.forEach((step, i) => {
    const at = `step ${i + 1}`;
    const actions = ACTIONS.filter((a) => step?.[a] !== undefined);
    if (actions.length !== 1) throw new Error(`${at} must have exactly one of ${ACTIONS.join(", ")}`);
    const [action] = actions;
    const value = step[action];
    if (action === "wait" && !(value > 0 && value <= 10)) throw new Error(`${at}: "wait" is seconds, up to 10`);
    if (action === "press" && !KEYS.includes(value)) throw new Error(`${at}: "press" must be one of ${KEYS.join(", ")}`);
    if (action === "scroll" && !Number.isFinite(value) && !text(value)) throw new Error(`${at}: "scroll" is pixels, or the text to scroll to`);
    if (["tap", "waitFor", "goto"].includes(action) && !text(value)) throw new Error(`${at}: "${action}" needs text`);
    if (action === "type" && !(text(value?.into) && text(value?.text, 1000))) {
      throw new Error(`${at}: "type" needs { "into": "<field>", "text": "<words>" }`);
    }
  });
  const hide = raw.hide ?? [];
  if (!Array.isArray(hide) || !hide.every((h) => text(h))) throw new Error('"hide" must be a list of texts or css= selectors');
  return { url: url.href, size, steps, hide };
}

/** Whether a page may be opened: the site itself, or a host the person listed. */
export function hostAllowed(address, hosts) {
  let host;
  try {
    const url = new URL(address);
    if (url.protocol === "about:" || url.protocol === "blob:" || url.protocol === "data:") return true;
    if (!/^https?:$/.test(url.protocol)) return false;
    host = url.hostname.toLowerCase();
  } catch {
    return false;
  }
  return hosts.some((h) => host === h || host.endsWith(`.${h}`));
}

/**
 * Turn frames stamped in wall time into the ones to keep and how long each
 * shows, with the cut spans (page loads, waiting for an answer) taken out.
 */
export function timeline(frames, start, end, cuts, fps = 30) {
  const merged = [];
  for (const [from, to] of [...cuts].filter(([a, b]) => b > a).sort((a, b) => a[0] - b[0])) {
    const last = merged.at(-1);
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else merged.push([Math.max(from, start), Math.min(to, end)]);
  }
  /** Seconds into the finished clip for a moment of the recording. */
  const at = (t) => {
    const clamped = Math.min(Math.max(t, start), end);
    let out = clamped - start;
    for (const [from, to] of merged) out -= Math.max(0, Math.min(clamped, to) - from);
    return Math.max(0, out);
  };
  const duration = at(end);
  const kept = [];
  for (const frame of frames) {
    if (frame.at > end) break;
    const t = at(frame.at);
    const last = kept.at(-1);
    // Frames before the start, inside a cut, or closer than the output's own
    // rate collapse onto one moment; the newest is what is on screen then.
    if (last && t - last.t < 0.9 / fps) last.file = frame.file;
    else kept.push({ file: frame.file, t });
  }
  if (kept[0]) kept[0].t = 0;
  return {
    at,
    duration,
    frames: kept.map((f, i) => ({ file: f.file, seconds: (kept[i + 1]?.t ?? duration) - f.t })).filter((f) => f.seconds > 0),
  };
}
