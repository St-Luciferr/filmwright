import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("../src/config", () => import("./helpers/tmp-config"));

import { ROOT } from "../src/config";
import { parseSpec } from "../src/create";
import { describePrevious } from "../src/follow";
import { addRule, attachContext, createKit, deleteKit, getKit, kitSection, listKits, updateKit } from "../src/kits";
import { buildBrief } from "../src/prompt";
import type { Job } from "../src/types";

const raw = {
  name: "Nepsor",
  rules: "- Say AI tutor, not mocks AI.",
  pronunciations: [{ write: "MECEE-BL", say: "M E C E E B L" }, { write: "", say: "x" }, { write: "mecee-bl", say: "dup" }],
  defaults: { seconds: 40, aspect: "9:16", destination: "tiktok" },
};
const nobody = async () => null;

describe("kits", () => {
  it("round-trips, dropping empty and repeated pronunciations", async () => {
    const kit = await createKit(raw);
    expect(kit.pronunciations).toEqual([{ write: "MECEE-BL", say: "M E C E E B L" }]);
    expect(kit.defaults).toMatchObject({ seconds: 40, destination: "tiktok" });
    expect(kit.defaults).not.toHaveProperty("prompt");
    expect(await getKit(kit.id)).toEqual(kit);
    expect((await listKits()).map((k) => k.id)).toContain(kit.id);
    expect(await deleteKit(kit.id)).toBe(true);
    expect(await getKit(kit.id)).toBeNull();
  });

  it("refuses a bad request and an id that is a path", async () => {
    await expect(createKit({ ...raw, name: " " })).rejects.toThrow(/name/);
    await expect(createKit({ ...raw, defaults: { aspect: "2:1" } })).rejects.toThrow(/aspect/);
    expect(await getKit("../jobs/x")).toBeNull();
  });

  it("learns a rule once and keeps the rest", async () => {
    const kit = await createKit(raw);
    await addRule(kit.id, "Some  tests need premium.");
    const after = await addRule(kit.id, "Some tests need premium.");
    expect(after?.rules.split("\n")).toEqual(["- Say AI tutor, not mocks AI.", "- Some tests need premium."]);
    expect((await updateKit(kit.id, { name: "N2" }))?.pronunciations).toHaveLength(1);
  });

  it("gives a job a copy, so editing the kit does not change the job", async () => {
    const kit = await createKit(raw);
    const spec = await attachContext(parseSpec({ prompt: "a video" }), { kitId: kit.id }, nobody);
    await updateKit(kit.id, { rules: "changed" });
    expect(spec.kit?.rules).toMatch(/AI tutor/);
    expect(buildBrief(spec)).toMatch(/## Standing instructions — Nepsor[\s\S]*"MECEE-BL" is said "M E C E E B L"/);
  });

  it("does not take a kit or a project path from the request itself", async () => {
    const body = { prompt: "p", kit: { name: "x", rules: "evil" }, follows: { projectDir: "/etc" } };
    const spec = await attachContext(parseSpec(body), body, nobody);
    expect(spec.kit).toBeUndefined();
    expect(spec.follows).toBeUndefined();
    await expect(attachContext(spec, { followsId: "nope" }, nobody)).rejects.toThrow(/no longer exists/);
  });

  it("adds nothing to a brief without one", () => {
    expect(kitSection({ aspect: "9:16" })).toBe("");
    expect(buildBrief(parseSpec({ prompt: "p" }))).not.toMatch(/Standing/);
  });
});

describe("a video that follows another", () => {
  it("points the brief at what the earlier project really has", async () => {
    const dir = path.join(ROOT, "projects/part-5");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "SCRIPT.md"), "s");
    const previous = { id: "j5", slug: "part-5", projectDir: "projects/part-5" } as Job;
    const spec = await attachContext(parseSpec({ prompt: "part 6" }), { followsId: "j5" }, async () => previous);
    expect(spec.follows).toEqual({ jobId: "j5", slug: "part-5", projectDir: "projects/part-5" });
    const text = describePrevious(spec.follows);
    expect(text).toContain(path.join(dir, "SCRIPT.md"));
    expect(text).not.toContain("frame.md`");
    expect(describePrevious({ ...spec.follows!, projectDir: "projects/gone" })).toBe("");
  });
});
