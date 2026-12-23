import { spawnSync } from "node:child_process";
import { childEnv } from "./env";

/**
 * Programs without which a run cannot end in a video.
 *
 * Only the render needs them, and it is the last thing to happen: one measured
 * run authored a whole video before learning that FFmpeg was not on PATH.
 */
const REQUIRED = ["ffmpeg", "ffprobe"];

/** Why a run started now could not finish, or null. */
export function missingTools(tools: readonly string[] = REQUIRED): string | null {
  const missing = tools.filter(
    (t) => spawnSync(t, ["-version"], { stdio: "ignore", env: childEnv(), timeout: 10_000 }).error,
  );
  if (!missing.length) return null;
  return (
    `${missing.join(" and ")} not found on the worker's PATH, and the render needs ` +
    `${missing.length > 1 ? "them" : "it"}. Install FFmpeg, restart the worker and run this again — nothing has been spent.`
  );
}
