import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("../src/config", () => import("./helpers/tmp-config"));

import { config } from "../src/config";
import {
  FRAME_WORKER,
  PACKETS_DIR,
  assembleScript,
  buildFramePackets,
  frameWorkerDefinition,
  listPackets,
} from "../src/workers";

const skills = config.skillsDir;
const project = fs.mkdtempSync(path.join(config.skillsDir, "..", "worker-project-"));

const role = () => fs.readFileSync(path.join(project, PACKETS_DIR, "_role.md"), "utf8");

beforeAll(() => {
  fs.mkdirSync(path.join(skills, "product-launch-video", "scripts"), { recursive: true });
  fs.writeFileSync(
    path.join(skills, "product-launch-video", "scripts", "assemble-index.mjs"),
    "// assembler",
  );
});
afterAll(() => fs.rmSync(project, { recursive: true, force: true }));

describe("frameWorkerDefinition", () => {
  it("carries its own model, effort and a file-only tool set", () => {
    const def = frameWorkerDefinition();
    expect(def.model).toBe("test-worker-model");
    expect(def.effort).toBe("medium");
    expect(def.maxTurns).toBe(10);
    expect(def.background).toBe(false);
    expect(def.tools).toEqual(["Read", "Write", "Edit", "Glob", "Grep"]);
    expect(def.tools).not.toContain("Bash");
    expect(def.tools).not.toContain("Agent");
    expect(def.prompt).toContain("_role.md");
    expect(def.prompt).toContain("compositions/frames/<frame_id>.html");
    // Frame ids start with a digit; ids must not (an invalid CSS selector).
    expect(def.prompt).toContain('id="f05-proof-title"');
    expect(FRAME_WORKER).toBe("frame-worker");
  });
});

describe("script resolution", () => {
  it("finds the assembler only where a workflow ships one", () => {
    expect(assembleScript("product-launch-video")).toMatch(/assemble-index\.mjs$/);
    expect(assembleScript("general-video")).toBeNull();
  });
});

describe("buildFramePackets", () => {
  const signal = new AbortController().signal;

  it("writes one packet per frame and lists them in order", async () => {
    fs.writeFileSync(
      path.join(project, "STORYBOARD.md"),
      [
        "## Frame 01 — Hook",
        "- src: compositions/frames/01-hook.html",
        "- duration: 4s",
        "- blueprint: kinetic-type-beats",
        "Scene 1 (0.0-4.0s): the hook lands.",
        "## Frame 02 — Proof",
        "- src: compositions/frames/02-proof.html",
        "- duration: 5s",
      ].join("\n"),
    );
    const log: string[] = [];
    const result = await buildFramePackets(project, signal, (l) => log.push(l));
    expect(result.ok).toBe(true);
    expect(result.frames).toEqual(["01-hook", "02-proof"]);
    expect(listPackets(project)).toEqual(["01-hook", "02-proof"]);
    expect(log.join("\n")).toContain("frame packets: 2");
    const packet = fs.readFileSync(path.join(project, PACKETS_DIR, "01-hook.md"), "utf8");
    expect(packet).toContain("Scene 1 (0.0-4.0s): the hook lands.");
    expect(packet).not.toContain("02-proof");
    // The template library is gone; its name would only send a worker looking.
    expect(packet).not.toContain("blueprint");
  });

  it("carries the storyboard's look when the project has no frame.md", async () => {
    const board = path.join(project, "STORYBOARD.md");
    const frames = fs.readFileSync(board, "utf8");
    const packet = () => fs.readFileSync(path.join(project, PACKETS_DIR, "02-proof.md"), "utf8");
    fs.writeFileSync(board, `# Global direction\n\nGround #0A1A24.\n\n${frames}`);
    await buildFramePackets(project, signal, () => {});
    expect(packet()).toContain("Ground #0A1A24.");
    expect(packet()).not.toContain("01-hook");
    fs.writeFileSync(path.join(project, "frame.md"), "# tokens");
    await buildFramePackets(project, signal, () => {});
    expect(packet()).not.toContain("Ground #0A1A24.");
    expect(packet()).toContain(path.join(project, "frame.md"));
    fs.rmSync(path.join(project, "frame.md"));
  });

  it("gives workers the contract, and no motion guide", () => {
    expect(role()).toMatch(/^# Frame worker — contract/);
    expect(role()).not.toMatch(/motion guide/i);
    // The caption line belongs to the dispatch, which knows whether there are captions.
    expect(role()).not.toContain("83%");
  });

  it("explains a storyboard the builder cannot split, and how to fix it", async () => {
    fs.rmSync(path.join(project, ".hyperframes"), { recursive: true, force: true });
    fs.writeFileSync(path.join(project, "STORYBOARD.md"), "## Frame 01 — No src\n- duration: 4s\n");
    const result = await buildFramePackets(project, signal, () => {});
    expect(result.ok).toBe(false);
    expect(result.frames).toEqual([]);
    expect(result.detail).toContain("missing src");
    expect(result.detail).toContain("build.mjs --project .");
  });
});
