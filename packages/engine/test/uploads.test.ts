import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";

vi.mock("../src/config", () => import("./helpers/tmp-config"));

import { DATA_DIR, ROOT, config } from "../src/config";
import { createJob, parseSpec } from "../src/create";
import { behaviours, readDeployment } from "../src/deployment";
import { NotLocal, findPicked } from "../src/files";
import { attachContext } from "../src/kits";
import { runJob } from "../src/pipeline";
import { buildBrief } from "../src/prompt";
import { getJob } from "../src/store";
import { PICK_SAMPLE, UPLOAD_CHUNK, WORKFLOWS, WORKFLOW_GROUPS, WORKFLOW_INFO } from "../src/types";
import { UploadOffset, appendUpload, beginUpload, dropUpload, linkClip, missingClips, neededClips, sweepUploads } from "../src/uploads";

const movie = (() => {
  const file = path.join(ROOT, "m.mp4");
  spawnSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "testsrc=s=64x36:d=1:r=10", "-f", "lavfi", "-i", "sine=d=1", "-shortest", file]);
  return fs.existsSync(file) ? fs.readFileSync(file) : null;
})();
const dir = (id: string) => path.join(DATA_DIR, "uploads", id);
const none = async () => null;

describe("starting an upload", () => {
  it("takes only what it can use, and never lets a name choose the path", async () => {
    await expect(beginUpload({ name: "notes.pdf", size: 5 })).rejects.toThrow(/not a video/);
    await expect(beginUpload({ name: "a.mp4", size: 0 })).rejects.toThrow(/empty/);
    await expect(beginUpload({ name: "a.mp4", size: 3e9 })).rejects.toThrow(/Give its location in the prompt/);
    const { id } = await beginUpload({ name: "../../x`\n<b>.mp4", size: 9 });
    expect(fs.readdirSync(dir(id)).sort()).toEqual(["clip.mp4", "meta.json"]);
    expect(JSON.parse(fs.readFileSync(path.join(dir(id), "meta.json"), "utf8")).name).toBe("x___b_.mp4");
    await expect(appendUpload("../jobs", 0, new Uint8Array(1))).rejects.toThrow(/no longer here/);
  });
});

describe("the pieces", () => {
  it("says where to carry on, refuses too much, and drops what is not a video", async () => {
    const { id } = await beginUpload({ name: "a.mp4", size: 8 });
    expect(await appendUpload(id, 0, new Uint8Array(5))).toEqual({ received: 5 });
    await expect(appendUpload(id, 0, new Uint8Array(5))).rejects.toMatchObject({ received: 5 });
    await expect(appendUpload(id, 0, new Uint8Array(5))).rejects.toBeInstanceOf(UploadOffset);
    await expect(appendUpload(id, 5, new Uint8Array(4))).rejects.toThrow(/larger/);
    await expect(attachContext(parseSpec({ prompt: "p" }), { clips: [{ id }] }, none)).rejects.toThrow(/not finished/);
    await expect(appendUpload(id, 5, new Uint8Array(3))).rejects.toThrow(/could not be read as a video/);
    expect(fs.existsSync(dir(id))).toBe(false);
    expect(UPLOAD_CHUNK).toBeLessThan(10_000_000);
  });
});

describe.skipIf(!movie)("an interrupted upload", () => {
  it("is finished when every byte arrived but the check never ran", async () => {
    const { id } = await beginUpload({ name: "a.mp4", size: movie!.length });
    fs.writeFileSync(path.join(dir(id), "clip.mp4"), movie!);
    const last = await appendUpload(id, 0, movie!);
    expect(last).toMatchObject({ received: movie!.length, clip: { width: 64 } });
  });

  it("adds a piece sent twice at once only once", async () => {
    const { id } = await beginUpload({ name: "a.mp4", size: 100 });
    const both = await Promise.allSettled([1, 2].map(() => appendUpload(id, 0, new Uint8Array(40))));
    expect(both.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(fs.statSync(path.join(dir(id), "clip.mp4")).size).toBe(40);
  });
});

describe.skipIf(!movie)("an attached video", () => {
  it("reaches the brief with its facts and note, and is kept while a job uses it", async () => {
    const bytes = movie!;
    const { id } = await beginUpload({ name: "Launch day.mp4", size: bytes.length });
    const half = Math.floor(bytes.length / 2);
    await appendUpload(id, 0, bytes.subarray(0, half));
    const { clip } = await appendUpload(id, half, bytes.subarray(half));
    expect(clip).toMatchObject({ name: "Launch day.mp4", width: 64, height: 36, audio: true });

    // Only the id and the note are the request's to choose.
    const spec = await attachContext(
      parseSpec({ prompt: "Cut a recap.", workflow: "footage-edit" }),
      { clips: [{ id, note: "the\nbig reveal", path: "/etc/passwd" }, { id }] },
      none,
    );
    expect(spec.clips).toHaveLength(1);
    const brief = buildBrief(spec);
    expect(brief).toContain(path.join(dir(id), "clip.mp4"));
    expect(brief).toContain("the big reveal");
    expect(brief).not.toContain("/etc/passwd");

    const old = Date.now() + 8 * 24 * 3600_000;
    await createJob(spec);
    await sweepUploads(old);
    expect(fs.existsSync(dir(id))).toBe(true);
    await expect(dropUpload(id)).rejects.toThrow(/uses that file/);

    const { id: spare } = await beginUpload({ name: "b.mov", size: 5 });
    await sweepUploads();
    expect(fs.existsSync(dir(spare))).toBe(true);
    await sweepUploads(old);
    expect(fs.existsSync(dir(spare))).toBe(false);
  });
});

describe("types of video", () => {
  it("are all described, grouped and accepted", () => {
    for (const w of WORKFLOWS) {
      expect(WORKFLOW_GROUPS).toContain(WORKFLOW_INFO[w].group);
      expect(parseSpec({ prompt: "p", workflow: w }).workflow).toBe(w);
    }
  });
});

describe("where the studio runs", () => {
  it("is hosted whenever others can reach it, unless told otherwise", () => {
    const at = (env: Record<string, string>) => readDeployment(env as unknown as NodeJS.ProcessEnv);
    expect(at({})).toEqual({ deployment: "local" });
    expect(at({ HOST: "127.0.0.1", FILMWRIGHT_ALLOWED_HOSTS: "localhost, [::1]" }).deployment).toBe("local");
    expect(at({ HOST: "0.0.0.0" }).deployment).toBe("hosted");
    expect(at({ FILMWRIGHT_ALLOWED_HOSTS: "studio.example" }).deployment).toBe("hosted");
    expect(at({ FILMWRIGHT_DEPLOYMENT: "Hosted" })).toEqual({ deployment: "hosted" });
    expect(at({ FILMWRIGHT_DEPLOYMENT: "local", HOST: "0.0.0.0" })).toMatchObject({ deployment: "local", warning: /./ });
    expect(at({ FILMWRIGHT_DEPLOYMENT: "prod" })).toMatchObject({ deployment: "hosted", warning: /./ });
    expect(behaviours("hosted").attachByPath).toBe(false);
  });
});

describe.skipIf(!movie)("a video used where it is", () => {
  const home = path.join(ROOT, "home");
  const file = path.join(home, "My clips", "a 1.mp4");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (movie) fs.writeFileSync(file, movie);

  it("is not copied, survives being detached, and is missed when it moves", async () => {
    const real = fs.realpathSync(file);
    const clip = await linkClip(file);
    expect(clip).toMatchObject({ path: real, linked: true, width: 64 });
    expect(fs.readdirSync(dir(clip.id))).toEqual(["meta.json"]);

    const ask = () => attachContext(parseSpec({ prompt: "p" }), { clips: [{ id: clip.id }] }, none);
    const spec = await ask();
    expect(buildBrief(spec)).toContain(`\`${real}\``);
    expect(missingClips(spec)).toEqual([]);
    fs.renameSync(file, `${file}.bak`);
    expect(missingClips(spec)).toEqual([real]);
    await expect(ask()).rejects.toThrow(/no longer at/);
    fs.renameSync(`${file}.bak`, file);

    await dropUpload(clip.id);
    expect(fs.existsSync(dir(clip.id))).toBe(false);
    expect(fs.readFileSync(file).equals(movie!)).toBe(true);
    await expect(linkClip("/etc/hostname")).rejects.toThrow(/not a video/);
  });

  it("is recognised by everything a browser tells about it", async () => {
    vi.spyOn(os, "homedir").mockReturnValue(home);
    const ends = Buffer.concat([movie!.subarray(0, PICK_SAMPLE), movie!.subarray(Math.max(0, movie!.length - PICK_SAMPLE))]);
    const picked = {
      name: "a 1.mp4", size: movie!.length, modified: Math.floor(fs.statSync(file).mtimeMs),
      sample: createHash("sha256").update(ends).digest("hex"),
    };
    expect(await findPicked(picked)).toBe(fs.realpathSync(file));
    for (const other of [{ name: "b.mp4" }, { size: 5 }, { modified: 0 }, { sample: "x" }]) {
      expect(await findPicked({ ...picked, ...other }, 500)).toBeNull();
    }
  });

  it("is given up on in time when a drive stops answering", async () => {
    vi.spyOn(os, "homedir").mockReturnValue(home);
    const stuck = vi.spyOn(fsp, "readdir").mockReturnValue(new Promise(() => {}) as never);
    const from = Date.now();
    expect(await findPicked({ name: "a.mp4", size: 1, modified: 1, sample: "" }, 200)).toBeNull();
    expect(Date.now() - from).toBeLessThan(1500);
    stuck.mockRestore();
  });

  it("is only done without once the project has its own version", async () => {
    const spec = await attachContext(parseSpec({ prompt: "p" }), { clips: [{ id: (await linkClip(file)).id }] }, none);
    const real = fs.realpathSync(file);
    const project = path.join(ROOT, "projects", "resumed");
    fs.mkdirSync(path.join(project, "assets", "video"), { recursive: true });
    // Footage from elsewhere is not the person's clip.
    fs.writeFileSync(path.join(project, "assets/video/demo.mp4"), "x");
    fs.renameSync(file, `${file}.bak`);
    try {
      expect(neededClips({ spec }, project)).toEqual([real]);
      expect(neededClips({ spec, resume: true }, project)).toEqual([real]);
      expect(neededClips({ spec, resume: true, revisionOf: "x" }, project)).toEqual([]);
    } finally {
      fs.renameSync(`${file}.bak`, file);
    }
    const helper = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../scripts/free-media.mjs");
    const done = spawnSync(process.execPath, [helper, "import", file, "--out", "assets/video/mine.mp4"], { cwd: project, encoding: "utf8" });
    expect(done.status, done.stderr).toBe(0);
    fs.renameSync(file, `${file}.bak`);
    expect(neededClips({ spec, resume: true }, project)).toEqual([]);
    fs.renameSync(`${file}.bak`, file);
  });

  it("is refused by the server when the studio is hosted", async () => {
    const { id } = await linkClip(file);
    const set = config as unknown as { attachByPath: boolean };
    set.attachByPath = false;
    try {
      await expect(linkClip(file)).rejects.toBeInstanceOf(NotLocal);
      await expect(findPicked({ name: "a 1.mp4", size: 1, modified: 1, sample: "" })).rejects.toBeInstanceOf(NotLocal);
      await expect(attachContext(parseSpec({ prompt: "p" }), { clips: [{ id }] }, none)).rejects.toBeInstanceOf(NotLocal);
      await expect(beginUpload({ name: "a.mp4", size: 3e9 })).rejects.toThrow(/over 2 GB\.$/);
    } finally {
      set.attachByPath = true;
    }
  });

  it("stops a run before anything is spent, and says what to do", async () => {
    const spec = await attachContext(parseSpec({ prompt: "p" }), { clips: [{ id: (await linkClip(file)).id }] }, none);
    const job = await createJob(spec);
    fs.renameSync(file, `${file}.bak`);
    await runJob(job);
    fs.renameSync(`${file}.bak`, file);
    const after = await getJob(job.id);
    expect(after).toMatchObject({ status: "failed", failure: { kind: "missing-clip", resumable: false } });
    expect(after!.failure!.hint).toMatch(/Nothing was spent/);
    expect(fs.existsSync(path.join(ROOT, "projects", job.slug))).toBe(false);
  });
});
