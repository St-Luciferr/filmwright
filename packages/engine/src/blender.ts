import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ROOT } from "./config";
import type { VideoSpec } from "./types";

/** The Blender `scripts/blender.mjs` would use: the managed copy, newest first, or one the person installed. */
export function blenderPath(): string | null {
  const declared = process.env.FILMWRIGHT_BLENDER;
  if (declared) return fs.existsSync(declared) ? declared : null;
  const cache = path.join(process.env.FILMWRIGHT_MEDIA_CACHE || path.join(os.homedir(), ".cache/filmwright"), "blender");
  const managed = fs.existsSync(cache)
    ? fs.readdirSync(cache).sort((a, b) => b.localeCompare(a, "en", { numeric: true })).map((d) => path.join(cache, d, "blender"))
    : [];
  const installed = (process.env.PATH ?? "").split(path.delimiter).map((d) => path.join(d, "blender"));
  return [...managed, ...installed].find((f) => fs.existsSync(f)) ?? null;
}

/** Whether there is a Blender to use. */
export const blenderInstalled = (): boolean => blenderPath() !== null;

/** What the agent is told about 3D. Empty unless the person turned it on. */
export function blenderSection(spec: VideoSpec): string {
  if (!spec.threeD) return "";
  const helper = `node ${ROOT}/scripts/blender.mjs`;
  return `### 3D — Blender (local, free)

You may make up to two short 3D shots with Blender, where depth earns its place: a
logo reveal, a turning phone with the product on its screen, a simple object. Do the
rest in HTML. A frame takes several seconds, so keep scenes light: a few objects,
one or two lights, plain materials, no glass or fog.

1. Write a Python script in \`blender/<name>.py\` that builds the scene from nothing and
   keyframes it: camera, lights, objects, and \`frame_end\` at 30 fps. Do not set the
   renderer, resolution or output; the helper does, for this video's frame.
2. \`${helper} still blender/<name>.py --aspect ${spec.aspect} --frame 30 --out blender/<name>.png\`
   Look at the picture. Fix framing and light here, where a try takes seconds.
3. \`${helper} render blender/<name>.py --aspect ${spec.aspect} --seconds <n> --out assets/video/<name>.mp4\`
   Six seconds at most. Run it in the background: it can take 20 minutes. It times
   a frame first and refuses a shot that would take too long. Then simplify the scene; do not split the shot to get round the limit.

A recorded demo can play on a 3D screen: load the clip as an image texture with
\`source = "MOVIE"\` and \`use_auto_refresh = True\`, and show it with an Emission shader at strength 1 so its
colours stay exact. If Blender is missing or a shot does
not work after two tries, make it in HTML and say so in your summary.
`;
}
