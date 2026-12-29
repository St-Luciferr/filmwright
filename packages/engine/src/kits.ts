import { randomUUID } from "node:crypto";
import fsp from "node:fs/promises";
import path from "node:path";
import { DATA_DIR } from "./config";
import { characterFor } from "./expressions";
import { SpecError, parseSpec } from "./create";
import { LogoError, PROJECT_LOGO, cornerRule, logoFile, saveLogo } from "./logo";
import { attachedClips } from "./uploads";
import { getWorld, worldOfProject, worldStyle } from "./world";
import { STORY_STYLE, isStory, NEW_WORLD, type Aspect, type Job, type Kit, type KitSnapshot, type Pronunciation, type VideoSpec } from "./types";

/**
 * Brand kits: what is true of every video for one brand.
 *
 * The same corrections kept coming back as revision notes, a paid run each —
 * how an acronym is said (three times), a product name, which features are paid.
 * A kit states them once, and every video made with it is told.
 *
 * A job stores a copy, not a reference: editing a kit must not change what a
 * queued or finished run was asked for.
 */
const KITS_DIR = path.join(DATA_DIR, "kits");
const ID = /^[0-9a-f-]{36}$/;

export const MAX_RULES = 4000;
const MAX_TERMS = 40;

const text = (v: unknown, max: number): string =>
  typeof v === "string" ? v.trim().slice(0, max) : "";

/** Validate pronunciations; a row with either side empty is dropped. */
export function parsePronunciations(raw: unknown): Pronunciation[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: Pronunciation[] = [];
  for (const row of raw as Record<string, unknown>[]) {
    const write = text(row?.write, 80);
    const say = text(row?.say, 160);
    if (!write || !say || seen.has(write.toLowerCase())) continue;
    seen.add(write.toLowerCase());
    out.push({ write, say });
  }
  if (out.length > MAX_TERMS) throw new SpecError(`A kit can hold ${MAX_TERMS} pronunciations.`);
  return out;
}

/** The settings a kit pre-fills, checked by the rules a new video is held to. */
function parseDefaults(raw: unknown): Kit["defaults"] {
  const { prompt: _p, kit: _k, follows: _f, demo: _d, ...defaults } = parseSpec({
    ...((raw ?? {}) as object),
    prompt: "(kit defaults)",
  });
  return defaults;
}

/** A new picture is saved, one already stored is kept, and null takes it away. */
async function parseLogo(raw: unknown): Promise<string | undefined> {
  if (typeof raw !== "string" || !raw) return undefined;
  if (logoFile(raw)) return raw;
  try {
    return await saveLogo(raw);
  } catch (err) {
    throw err instanceof LogoError ? new SpecError(err.message) : err;
  }
}

async function parseKit(raw: unknown): Promise<Pick<Kit, "name" | "rules" | "pronunciations" | "defaults" | "logo" | "watermark">> {
  const b = (raw ?? {}) as Record<string, unknown>;
  const name = text(b.name, 60);
  if (!name) throw new SpecError("A kit needs a name.");
  if (typeof b.rules === "string" && b.rules.trim().length > MAX_RULES) {
    throw new SpecError(`Standing instructions are too long (max ${MAX_RULES} characters).`);
  }
  const kit = {
    name,
    rules: text(b.rules, MAX_RULES),
    pronunciations: parsePronunciations(b.pronunciations),
    defaults: parseDefaults(b.defaults),
  };
  const logo = await parseLogo(b.logo);
  return { ...kit, logo, watermark: logo ? b.watermark !== false : undefined };
}

const kitFile = (id: string) => path.join(KITS_DIR, `${id}.json`);

export async function getKit(id: string): Promise<Kit | null> {
  // The id comes from a URL and becomes a file name.
  if (!ID.test(id)) return null;
  try {
    return JSON.parse(await fsp.readFile(kitFile(id), "utf8")) as Kit;
  } catch {
    return null;
  }
}

export async function listKits(): Promise<Kit[]> {
  const names = await fsp.readdir(KITS_DIR).catch(() => [] as string[]);
  const kits = await Promise.all(
    names.filter((n) => n.endsWith(".json")).map((n) => getKit(n.slice(0, -5))),
  );
  return kits.filter((k): k is Kit => k !== null).sort((a, b) => a.name.localeCompare(b.name));
}

async function write(kit: Kit): Promise<Kit> {
  await fsp.mkdir(KITS_DIR, { recursive: true });
  const tmp = `${kitFile(kit.id)}.${randomUUID()}.tmp`;
  await fsp.writeFile(tmp, `${JSON.stringify(kit, null, 2)}\n`, "utf8");
  await fsp.rename(tmp, kitFile(kit.id));
  return kit;
}

export async function createKit(raw: unknown): Promise<Kit> {
  const now = new Date().toISOString();
  return write({ id: randomUUID(), createdAt: now, updatedAt: now, ...(await parseKit(raw)) });
}

/** Change a kit. Keys left out keep their value. */
export async function updateKit(id: string, raw: unknown): Promise<Kit | null> {
  const kit = await getKit(id);
  if (!kit) return null;
  const changes = (raw ?? {}) as Record<string, unknown>;
  return write({ ...kit, ...(await parseKit({ ...kit, ...changes })), updatedAt: new Date().toISOString() });
}

/** Add one standing instruction, unless the kit already says it. */
export async function addRule(id: string, rule: string): Promise<Kit | null> {
  const kit = await getKit(id);
  if (!kit) return null;
  const line = `- ${rule.replace(/\s+/g, " ").trim()}`;
  if (line === "- ") throw new SpecError("There is no instruction to add.");
  if (kit.rules.split("\n").includes(line)) return kit;
  return updateKit(id, { rules: [kit.rules, line].filter(Boolean).join("\n") });
}

export async function deleteKit(id: string): Promise<boolean> {
  if (!(await getKit(id))) return false;
  await fsp.rm(kitFile(id), { force: true });
  return true;
}

export const snapshot = (kit: Kit): KitSnapshot => ({
  id: kit.id,
  name: kit.name,
  rules: kit.rules,
  pronunciations: kit.pronunciations,
  ...(kit.logo ? { logo: kit.logo } : {}),
});

/**
 * Attach the kit and the previous video named in a request.
 *
 * Both are looked up here rather than accepted from the body: a path sent by a
 * client would otherwise reach the agent as a directory to read.
 */
export async function attachContext(
  spec: VideoSpec,
  body: unknown,
  findJob: (id: string) => Promise<Job | null>,
): Promise<VideoSpec> {
  const b = (body ?? {}) as Record<string, unknown>;
  const out = { ...spec };
  if (typeof b.kitId === "string" && b.kitId) {
    const kit = await getKit(b.kitId);
    if (!kit) throw new SpecError("That brand kit no longer exists.");
    out.kit = snapshot(kit);
    if (b.watermark === true && kit.logo) out.watermark = kit.logo;
  }
  if (typeof b.followsId === "string" && b.followsId) {
    const previous = await findJob(b.followsId);
    if (!previous?.projectDir) throw new SpecError("The video to follow no longer exists.");
    out.follows = { jobId: previous.id, slug: previous.slug, projectDir: previous.projectDir, ...(b.translate === true ? { translate: true } : {}) };
  }
  if (isStory(out)) {
    const asked = typeof b.worldId === "string" && b.worldId ? b.worldId : null;
    // The next episode is set where the last one was, unless they chose otherwise.
    const world = asked === null ? (out.follows && worldOfProject(out.follows.slug)) || NEW_WORLD : asked === NEW_WORLD.id ? NEW_WORLD : getWorld(asked);
    if (!world) throw new SpecError("That story world no longer exists.");
    const other = world.id !== NEW_WORLD.id && worldStyle(world.id) !== STORY_STYLE[out.workflow];
    // The world of the video it follows is only a guess; one they chose is not.
    if (other && asked !== null) throw new SpecError(`${world.name} is drawn ${worldStyle(world.id) === "anime" ? "as anime. Choose “Anime episode”" : "in clay. Choose “3D story”"}, or another world.`);
    out.world = other ? NEW_WORLD : world;
  }
  // Drawn stories have a cast of their own.
  if (b.character && !isStory(out) && out.workflow !== "character-story") out.character = characterFor(b.character);
  const clips = await attachedClips(b.clips);
  if (clips.length) out.clips = clips;
  return out;
}

/** The kit as the agent reads it, or an empty string. */
export function kitSection({ kit, aspect, watermark }: { kit?: KitSnapshot; aspect: Aspect; watermark?: string }): string {
  const corner = watermark ? cornerRule(aspect) : "";
  if (!kit || (!kit.rules && !kit.pronunciations.length && !kit.logo)) return corner && `## Logo\n\n${corner}`;
  const said = kit.pronunciations.map((p) => `- "${p.write}" is said "${p.say}"`).join("\n");
  return [
    `## Standing instructions — ${kit.name}`,
    "These hold for every video made for this brand. Where the intent says otherwise, the intent wins.",
    kit.rules,
    kit.logo &&
      `The brand's logo is \`${PROJECT_LOGO}\`. Where a scene calls for the logo, such as the closing one, ` +
        "use that file as it is: never redraw, recolour or stretch it.",
    corner,
    said &&
      `Pronunciation (the platform applies these when it synthesises a line, so write the ` +
        `normal spelling in \`--text\`, the script and the captions):\n${said}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}
