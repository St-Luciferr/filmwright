import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const cache = vi.hoisted(() => (process.env.FILMWRIGHT_MEDIA_CACHE = `${process.env.TMPDIR || "/tmp"}/fw-creature-${process.pid}`));
vi.mock("../src/config", () => import("./helpers/tmp-config"));
vi.mock("../src/blender", async () => ({ ...(await vi.importActual<object>("../src/blender")), blenderPath: () => "blender" }));
const ran: string[][] = [];
vi.mock("../src/render", () => ({
  runCommand: async (cmd: string, args: string[], _dir: string, line: (l: string) => void) => {
    ran.push([cmd, ...args]);
    if (cmd === "blender") line('MEASURED {"size":[1,2,0.5],"length":[],"height":[]}');
    return { code: 0 };
  },
}));

import { creatureOf, findCreatures, readStudied, studyCreature } from "../src/creature";

const id = (c: string) => c.repeat(32);
const model = (c: string, name: string, label = "CC Attribution", more: object = {}) => ({
  uid: id(c), name, faceCount: 5000, license: { label }, user: { displayName: "Ann" }, thumbnails: { images: [{ url: `https://img.test/${c}.jpg`, width: 400 }] }, ...more,
});
let found: ReturnType<typeof model>[] = [];
const asked: string[] = [];
let dir = "";
const signal = new AbortController().signal;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "creature-"));
  ran.length = asked.length = 0;
  vi.stubGlobal("fetch", async (url: string) => {
    asked.push(url);
    if (url.includes("object-paths")) return new Response(zlib.gzipSync(JSON.stringify(Object.fromEntries(["a", "b", "c", "d", "e"].map((c) => [id(c), `glbs/${c}.glb`])))));
    if (url.includes("/search?")) return Response.json({ results: found });
    if (url.includes("/v3/models/")) return Response.json(found.find((m) => url.endsWith(m.uid)));
    return new Response(url.endsWith(".glb") ? "glTFxxxx" : "jpg");
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  for (const d of [dir, cache]) fs.rmSync(d, { recursive: true, force: true });
});

it.each([
  ["CC Attribution", "CC BY 4.0"], ["CC0 Public Domain", "CC0"], ["CC Attribution-ShareAlike", undefined], ["CC Attribution-NonCommercial", undefined],
  ["CC Attribution-NoDerivs", undefined], ["Free Standard", undefined], ["constructor", undefined], [undefined, undefined],
])("%s may be used commercially: %s", (label, licence) => {
  expect(creatureOf({ ...model("a", "Otter"), license: { label } })?.licence).toBe(licence);
});

it("offers only what may be used and can be fetched, whole animals before bones", async () => {
  found = [model("a", "Otter skull"), model("b", "Kelp forest"), model("c", "River\n otter"), model("d", "Otter", "CC Attribution-NonCommercial"), model("f", "Otter that is not in the copy"), model("e", "Otter", undefined, { isAgeRestricted: true })];
  const { list, picture } = await findCreatures(dir, "otter", signal);
  expect(list.map((c) => c.name)).toEqual(["River otter", "Kelp forest", "Otter skull"]);
  expect(picture).toBe("reference/models/found.png");
  expect(asked.filter((u) => u.includes("img.test"))).toHaveLength(3);
});

it("measures a model, and remembers whose it was", async () => {
  found = [model("a", "Otter")];
  for (let n = 0; n < 2; n++) {
    const got = await studyCreature(dir, id("a"), "cast/ines", { turn: 90, box: [0, 1, 0, 0.3, 0, 1] }, signal);
    expect(got).toMatchObject({ creature: { name: "Otter", author: "Ann" }, measures: { size: [1, 2, 0.5] }, sheet: "reference/models/aaaaaaaa-close.png" });
  }
  expect(ran[0]!.join(" ")).toMatch(/--disable-autoexec.*--turn 90 --tilt 0 --box 0,1,0,0.3,0,1/);
  expect(asked.filter((u) => u.endsWith(".glb"))).toHaveLength(1);
  expect(readStudied(path.join(dir, "world"))).toEqual({ "cast/ines": [{ name: "Otter", author: "Ann", licence: "CC BY 4.0", url: `https://sketchfab.com/3d-models/${id("a")}` }] });
});

it("does not fetch a model whose licence forbids commercial use, even when asked for by id", async () => {
  found = [model("d", "Otter", "CC Attribution-NonCommercial")];
  await expect(studyCreature(dir, id("d"), "cast/ines", {}, signal)).rejects.toThrow("may not be used: its licence is CC Attribution-NonCommercial");
  await expect(studyCreature(dir, "../../x", "cast/ines", {}, signal)).rejects.toThrow("32 letters");
  expect(asked.some((u) => u.endsWith(".glb"))).toBe(false);
  expect(readStudied(path.join(dir, "world"))).toEqual({});
});
