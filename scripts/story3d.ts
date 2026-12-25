/**
 * story3d — check a 3D story's shot list, and look at its shots.
 *
 *   tsx scripts/story3d.ts world                check the characters and places, and draw the ones that changed
 *   tsx scripts/story3d.ts world cast/pim       only that one
 *   tsx scripts/story3d.ts check
 *   tsx scripts/story3d.ts stills               every shot that changed since it was last drawn
 *   tsx scripts/story3d.ts still shot-03 --at 2.5
 *
 * Runs from the project folder.
 */
import path from "node:path";
import { drawDesign, drawStill, readStory, stills, storySpec, writeStory } from "../packages/engine/src/story3d";
import { WORLD_DIR, designs, readWorld } from "../packages/engine/src/world";

const [command, ...rest] = process.argv.slice(2);
const dir = process.cwd();
const die = (message: string): never => {
  console.error(message);
  process.exit(1);
};
const spec = storySpec(dir) ?? die("Run this from the video's project folder.");
if (command === "world") {
  const { world, problems } = readWorld(path.join(dir, WORLD_DIR));
  if (!world) die(`The world has ${problems.length} problem(s):\n${problems.map((p) => `- ${p}`).join("\n")}`);
  const every = designs(world!);
  const want = rest[0] ? every.filter((d) => d.key === rest[0]) : every;
  if (!want.length) die(`There is no "${rest[0]}". There are ${every.map((d) => d.key).join(", ")}.`);
  let bad = 0;
  for (const d of want) {
    const got = await drawDesign(dir, world!, d, new AbortController().signal).catch((err: Error) => ({ sheet: "", problems: [err.message] }));
    bad += got.problems.length;
    console.log(`${d.key}: ${got.sheet || "not drawn"}${got.problems.map((p) => `\n  - ${p}`).join("")}`);
  }
  if (bad) die(`${bad} problem(s) to fix. Look at the pictures too.`);
  console.log("The designs can be used. Look at each picture before you go on.");
  process.exit(0);
}
const { story, problems } = readStory(dir, spec);
if (!story) die(`The shot list has ${problems.length} problem(s):\n${problems.map((p) => `- ${p}`).join("\n")}`);

const list = story!.shots;
if (command === "check") {
  writeStory(dir, story!, spec);
  for (const c of list) {
    console.log(`${c.id}  ${c.seconds.toFixed(2)}s${c.lines.length ? `  ${c.lines.map((l) => `line ${l.id} at ${l.at.toFixed(2)}`).join(", ")}` : ""}`);
  }
  console.log(`The shot list is sound: ${list.length} shots, ${list.reduce((n, c) => n + c.seconds, 0).toFixed(1)}s.`);
} else if (command === "still" || command === "stills") {
  const flag = rest.indexOf("--at");
  const at = flag >= 0 ? Number(rest[flag + 1]) : undefined;
  if (at !== undefined && !Number.isFinite(at)) die("--at takes seconds from the start of the shot.");
  const have = stills(dir, story!);
  const want = command === "still" ? list.filter((c) => c.id === rest[0]) : list.filter((_, i) => !have[i]);
  if (command === "still" && !want.length) die(`There is no shot "${rest[0]}". They are ${list.map((c) => c.id).join(", ")}.`);
  for (const c of want) console.log(`${c.id}: ${await drawStill(dir, c, at, new AbortController().signal)}`);
  if (command === "stills") console.log(`${list.length} shots, all with a current picture:\n${stills(dir, story!).join("\n")}`);
} else die("usage: story3d <world [cast/name]|check|stills|still <shot> [--at seconds]>");
