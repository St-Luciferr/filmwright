import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { quietCliLog } from "./cli-log";
import { ROOT, config, hyperframes } from "./config";
import { childEnv } from "./env";
import { findRender } from "./stages";

export type RenderResult = { ok: boolean; output?: string; error?: string };

export type Renderer = {
  name: string;
  render(
    projectDir: string,
    onLine: (line: string) => void,
    signal: AbortSignal,
  ): Promise<RenderResult>;
};

/** hyperframes colours its progress output; the job log wants it plain. */
const ANSI = new RegExp("\\u001b\\[[0-9;]*m", "g");

export function runCommand(
  command: string,
  args: string[],
  cwd: string,
  onLine: (line: string) => void,
  signal: AbortSignal,
  env: Record<string, string> = {},
): Promise<{ code: number | null }> {
  return new Promise((resolve, reject) => {
    // `npx --yes` fetches and executes a package from the registry. It needs
    // PATH and the node/npm configuration; it does not need an API key.
    const child = spawn(command, args, { cwd, signal, env: childEnv(env) });
    let buffer = "";
    const consume = (chunk: Buffer) => {
      buffer += chunk.toString("utf8");
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        const clean = line.replace(ANSI, "").trimEnd();
        if (clean) onLine(clean);
      }
    };
    child.stdout.on("data", consume);
    child.stderr.on("data", consume);
    child.on("error", reject);
    child.on("close", (code) => {
      const tail = buffer.replace(ANSI, "").trim();
      if (tail) onLine(tail);
      resolve({ code });
    });
  });
}

/** Identity of a render output: its path and when it was last written. */
export function renderStamp(file: string | null): string | null {
  if (!file) return null;
  try {
    return `${file}:${fs.statSync(file).mtimeMs}`;
  } catch {
    return null;
  }
}

/**
 * Re-encode any clip under `assets/` the browser cannot seek (index at the end
 * of the file, keyframes more than 2 s apart). The person's own clips arrive
 * like that; left alone they freeze frames in the render and, on 0.8.153, hang
 * the check's runtime pass. Already-seekable clips are not touched, so this
 * costs one ffprobe per clip on every later call. A failure here is logged and
 * never fatal: the clip is still the clip.
 */
export async function normalizeFootage(
  projectDir: string,
  onLine: (line: string) => void,
  signal: AbortSignal,
): Promise<void> {
  if (!fs.existsSync(path.join(projectDir, "assets"))) return;
  try {
    const { code } = await runCommand(
      "node",
      [path.join(ROOT, "scripts", "free-media.mjs"), "normalize", "--dir", "assets"],
      projectDir,
      (line) => {
        if (!line.startsWith("every clip")) onLine(line);
      },
      signal,
    );
    if (code !== 0) onLine(`footage normalize exited ${code}; continuing with the clips as they are`);
  } catch (err) {
    if (signal.aborted) throw err;
    onLine(`footage normalize failed: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** Renders on this machine with the pinned hyperframes CLI. */
export const localRenderer: Renderer = {
  name: "local",
  async render(projectDir, onLine, signal) {
    // What was already there. "An mp4 exists" is not evidence that this render
    // produced one — a failed render in a project that has rendered before
    // would otherwise report success and hand back the previous cut.
    const before = renderStamp(findRender(projectDir));
    try {
      await normalizeFootage(projectDir, onLine, signal);
      const { code } = await runCommand(
        "npx",
        // Every launch of the CLI prefers npm's cached copy. The version is pinned,
        // so that copy is the right one, and without this each launch waits on
        // the registry: over a minute when the network is down.
        ["--yes", "--prefer-offline", hyperframes, "render", "."],
        projectDir,
        quietCliLog(onLine),
        signal,
      );
      const output = findRender(projectDir);
      if (!output || renderStamp(output) === before) {
        return {
          ok: false,
          error: `render exited with code ${code} and produced no new mp4`,
        };
      }
      return { ok: true, output };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  },
};

const RENDERERS: Record<string, Renderer> = {
  local: localRenderer,
};

export function getRenderer(): Renderer {
  const renderer = RENDERERS[config.renderer];
  if (!renderer) {
    throw new Error(
      `Unknown renderer "${config.renderer}". Available: ${Object.keys(RENDERERS).join(", ")}`,
    );
  }
  return renderer;
}
