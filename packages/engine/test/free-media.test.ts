import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

const SCRIPT = path.resolve(__dirname, "../../../scripts/free-media.mjs");
const HOOK = pathToFileURL(path.join(__dirname, "helpers/stalling-fetch.mjs")).href;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "filmwright-media-"));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

const image = (env: Record<string, string> = {}) =>
  new Promise<{ code: number; stdout: string; stderr: string }>((resolve) => {
    execFile(
      process.execPath,
      ["--import", HOOK, SCRIPT, "image", "--provider", "openverse", "--intent", "waves", "--out", "a.jpg"],
      { cwd: tmp, env: { ...process.env, ...env }, timeout: 15_000 },
      (err, stdout, stderr) =>
        resolve({ code: err ? Number(err.code ?? -1) : 0, stdout, stderr }),
    );
  });

describe("free-media against a host that never answers", () => {
  it("retries a stalled search and walks past a stalled download", async () => {
    const { code, stdout, stderr } = await image({ STALL_SEARCHES: "1" });
    expect(stderr.match(/FETCH api\.openverse\.org/g)).toHaveLength(2);
    expect(stdout).toMatch(/resolved image/);
    expect(code).toBe(0);
    expect(fs.statSync(path.join(tmp, "a.jpg")).size).toBe(4096);
  });

  it("gives up with a reason when the search keeps stalling", async () => {
    const { code, stderr } = await image({ STALL_SEARCHES: "9" });
    expect(code).toBe(1);
    expect(stderr).toMatch(/no answer from api\.openverse\.org within 20s/);
    expect(stderr.match(/FETCH/g)).toHaveLength(2);
  });
});
