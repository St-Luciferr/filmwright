/**
 * Edits a person made by hand in the timeline editor, kept across assemblies.
 *
 * The editor (HyperFrames' own Studio, `hyperframes preview`) writes timing
 * straight into `index.html`: a clip dragged to 9 s becomes `data-start="9"`.
 * But `index.html` is not a source in this pipeline — the workflow's assembler
 * rebuilds it from STORYBOARD.md and the frame files whenever a frame changes,
 * which an agent revision always does. Without help, the first revision after a
 * hand edit would quietly put every clip back where the storyboard had it.
 *
 * So the engine diffs `index.html` around each editing session and keeps the
 * result in `.hyperframes/manual-edits.json` — the attributes the person set,
 * the elements they deleted, the ones they added (a split) — and the assemble
 * wrapper applies that ledger after every assembly. Pure string functions: no
 * DOM, the same regex-over-tags approach as the rest of the scripts.
 */

/** The attributes that place an element on the timeline. Everything the editor's track view changes. */
export const TIMING_ATTRS = [
  "data-start",
  "data-duration",
  "data-track-index",
  "data-volume",
  "data-media-start",
  "data-playback-rate",
];

export const LEDGER = ".hyperframes/manual-edits.json";

const OPEN = /<(div|video|audio|img|section)\b((?:[^>"']|"[^"]*"|'[^']*')*)>/gi;

const attrOf = (attrs, name) => {
  const m = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i").exec(attrs);
  return m ? (m[2] ?? m[3] ?? "") : null;
};

/** The editor tags every element it can select with `data-hf-id`. They mean nothing outside it. */
export function stripEditorIds(html) {
  return html.replace(/\s+data-hf-id\s*=\s*("[^"]*"|'[^']*')/g, "");
}

/**
 * Whether two files are the same composition, ignoring what opening the editor
 * does to every file it loads: its ids, `<!DOCTYPE>` case, self-closing slashes,
 * and attributes rewrapped onto one line.
 */
export function sameMarkup(a, b) {
  const norm = (s) =>
    stripEditorIds(s)
      .replace(/<!doctype/i, "<!doctype")
      .replace(/\s*\/>/g, ">")
      .replace(/>\s+</g, "><")
      .replace(/\s+/g, " ")
      .replace(/ ?= ?/g, "=")
      .replace(/ >/g, ">")
      .trim();
  return norm(a) === norm(b);
}

/** End index of the element whose open tag ends at `from`, counting nested same-name tags. */
function closeOf(html, tag, from) {
  if (tag === "img") return from;
  const re = new RegExp(`<(/?)${tag}\\b[^>]*>`, "gi");
  re.lastIndex = from;
  let depth = 1;
  for (let m; (m = re.exec(html)); ) {
    depth += m[1] ? -1 : 1;
    if (depth === 0) return m.index + m[0].length;
  }
  return from;
}

/**
 * Every element on the timeline that has an id, in document order: the frame
 * hosts, media, overlays. The root is the timeline itself, not a clip on it.
 */
export function timedElements(html) {
  const out = [];
  OPEN.lastIndex = 0;
  for (let m; (m = OPEN.exec(html)); ) {
    const attrs = m[2];
    const id = attrOf(attrs, "id");
    if (!id || id === "root" || attrOf(attrs, "data-start") === null) continue;
    const end = closeOf(html, m[1].toLowerCase(), m.index + m[0].length);
    const timing = {};
    for (const a of TIMING_ATTRS) timing[a] = attrOf(attrs, a);
    out.push({
      id,
      tag: m[1].toLowerCase(),
      timing,
      html: stripEditorIds(html.slice(m.index, end)),
      start: m.index,
      end,
    });
  }
  return out;
}

const LABEL = {
  "data-start": "starts",
  "data-duration": "lasts",
  "data-track-index": "track",
  "data-volume": "volume",
  "data-media-start": "media offset",
  "data-playback-rate": "speed",
};

const seconds = new Set(["data-start", "data-duration", "data-media-start"]);
const show = (attr, v) => (v === null ? "unset" : seconds.has(attr) ? `${v}s` : v);

/**
 * What changed on the timeline between two versions of `index.html`.
 *
 * `pins` holds the value each changed attribute now has (null: removed);
 * `added` remembers where a new element sat, so it can be put back after an
 * assembly that does not know about it.
 */
export function diffTimeline(before, after) {
  const was = new Map(timedElements(before).map((e) => [e.id, e]));
  const now = timedElements(after);
  const ids = new Set(now.map((e) => e.id));
  const pins = {};
  const added = [];
  const changes = [];

  now.forEach((e, i) => {
    const old = was.get(e.id);
    if (!old) {
      added.push({ id: e.id, after: i > 0 ? now[i - 1].id : null, html: e.html });
      changes.push(`added ${e.tag} \`${e.id}\` at ${show("data-start", e.timing["data-start"])}`);
      return;
    }
    const diff = [];
    for (const a of TIMING_ATTRS) {
      if (old.timing[a] === e.timing[a]) continue;
      (pins[e.id] ??= {})[a] = e.timing[a];
      diff.push(`${LABEL[a]} ${show(a, e.timing[a])} (was ${show(a, old.timing[a])})`);
    }
    if (diff.length) changes.push(`\`${e.id}\` ${diff.join(", ")}`);
  });
  const removed = [...was.keys()].filter((id) => !ids.has(id));
  for (const id of removed) changes.push(`removed \`${id}\``);
  return { pins, removed, added, changes };
}

export const emptyLedger = () => ({ pins: {}, removed: [], added: [], records: [] });

/** Fold one session's diff into the ledger. Later edits to the same attribute win. */
export function mergeLedger(ledger, diff) {
  const next = structuredClone(ledger);
  for (const id of diff.removed) {
    delete next.pins[id];
    next.added = next.added.filter((a) => a.id !== id);
    // Deleting an element the person themselves added just undoes the add.
    if (!ledger.added.some((a) => a.id === id) && !next.removed.includes(id)) next.removed.push(id);
  }
  for (const [id, attrs] of Object.entries(diff.pins)) {
    next.pins[id] = { ...next.pins[id], ...attrs };
  }
  for (const a of diff.added) {
    next.removed = next.removed.filter((id) => id !== a.id);
    next.added = [...next.added.filter((x) => x.id !== a.id), a];
  }
  return next;
}

function setAttr(tag, name, value) {
  const re = new RegExp(`(\\s${name}\\s*=\\s*)("[^"]*"|'[^']*')`, "i");
  if (value === null) return tag.replace(new RegExp(`\\s${name}\\s*=\\s*("[^"]*"|'[^']*')`, "i"), "");
  if (re.test(tag)) return tag.replace(re, `$1"${value}"`);
  return tag.replace(/\s*(\/?)>$/, ` ${name}="${value}"$1>`);
}

/**
 * Put the person's edits back into a freshly assembled `index.html`.
 * Returns the new markup and one line per thing it did, for the log; an edit
 * whose element no longer exists is reported, not forced in.
 */
export function applyLedger(html, ledger) {
  const applied = [];
  let out = html;

  for (const id of ledger.removed ?? []) {
    const e = timedElements(out).find((x) => x.id === id);
    if (!e) continue;
    const tail = out.slice(e.end).match(/^[ \t]*\n/)?.[0].length ?? 0;
    const lead = out.slice(0, e.start).match(/[ \t]*$/)?.[0].length ?? 0;
    out = out.slice(0, e.start - lead) + out.slice(e.end + tail);
    applied.push(`removed \`${id}\``);
  }

  for (const a of ledger.added ?? []) {
    const els = timedElements(out);
    if (els.some((x) => x.id === a.id)) continue;
    const anchor = a.after ? els.find((x) => x.id === a.after) : null;
    if (!anchor) {
      applied.push(`could not put back \`${a.id}\`: \`${a.after}\` is no longer on the timeline`);
      continue;
    }
    out = `${out.slice(0, anchor.end)}\n${a.html}${out.slice(anchor.end)}`;
    applied.push(`put back \`${a.id}\``);
  }

  for (const [id, attrs] of Object.entries(ledger.pins ?? {})) {
    const e = timedElements(out).find((x) => x.id === id);
    if (!e) {
      applied.push(`could not re-apply timing to \`${id}\`: it is no longer on the timeline`);
      continue;
    }
    const open = /^<(?:[^>"']|"[^"]*"|'[^']*')*>/.exec(out.slice(e.start))[0];
    let tag = open;
    for (const [name, value] of Object.entries(attrs)) tag = setAttr(tag, name, value);
    if (tag === open) continue;
    out = out.slice(0, e.start) + tag + out.slice(e.start + open.length);
    applied.push(`re-applied timing to \`${id}\``);
  }
  return { html: out, applied };
}
