import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { deflateRawSync } from "node:zlib";
import { afterAll, expect, it, vi } from "vitest";

vi.mock("../src/config", () => import("./helpers/tmp-config"));
vi.mock("../src/blender", async () => ({ ...(await vi.importActual<object>("../src/blender")), blenderInstalled: () => true }));

import { DATA_DIR, ROOT } from "../src/config";
import { parseSpec } from "../src/create";
import { MAX_DOC_CHARS, countWords, documentText } from "../src/documents";
import { attachContext } from "../src/kits";
import { buildBrief } from "../src/prompt";
import type { Job } from "../src/types";
import { appendUpload, beginUpload, linkClip } from "../src/uploads";
import { WORKFLOW } from "../src/workflow";
import { buildWorldPrompt, createWorldBuild, scaffoldWorld } from "../src/worldbuild";

afterAll(() => fs.rmSync(ROOT, { recursive: true, force: true }));

const file = (name: string, body: string | Buffer) => {
  const at = path.join(ROOT, name);
  fs.writeFileSync(at, body);
  return at;
};
/** A zip with one squeezed file in it, which is all of a Word document that is read. */
const docx = (body: string): Buffer => {
  const name = Buffer.from("word/document.xml");
  const data = deflateRawSync(Buffer.from(`<w:document><w:body>${body}</w:body></w:document>`));
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(name.length, 26);
  const entry = Buffer.alloc(46);
  entry.writeUInt32LE(0x02014b50, 0);
  entry.writeUInt16LE(8, 10);
  entry.writeUInt32LE(data.length, 20);
  entry.writeUInt16LE(name.length, 28);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(30 + name.length + data.length, 16);
  return Buffer.concat([local, name, data, entry, name, end]);
};
const p = (text: string, style = "") => `<w:p>${style && `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>`}<w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
const attach = async (name: string, body: string | Buffer) => {
  const bytes = Buffer.from(body);
  const { id } = await beginUpload({ name, size: bytes.length });
  return (await appendUpload(id, 0, bytes)).clip!;
};

it("takes the words out of a Word document, with a table row on each line", async () => {
  const cell = (t: string) => `<w:tc>${p(t)}</w:tc>`;
  const at = file("a.docx", docx(
    p("The Launch", "Title") + p("Tom &amp; Ana &#8212; day one") +
    "<w:p><w:r><w:delText>cut this</w:delText></w:r><w:r><w:t>Hel</w:t></w:r><w:r><w:t>lo</w:t></w:r></w:p>" +
    `<w:tbl><w:tr>${cell("Shot 1")}${cell("Kitchen")}</w:tr><w:tr>${cell("Shot 2")}${cell("Street")}</w:tr></w:tbl>` +
    `<mc:AlternateContent><mc:Choice>${p("Boxed")}</mc:Choice><mc:Fallback>${p("Boxed")}</mc:Fallback></mc:AlternateContent>`,
  ));
  expect(await documentText(at)).toBe("# The Launch\nTom & Ana — day one\nHello\nShot 1 | Kitchen\nShot 2 | Street\nBoxed");
});

it("reads text however it was saved, and says why a file cannot be read", async () => {
  expect(await documentText(file("u16.txt", Buffer.from("\ufeffcafé\r\nnoir", "utf16le")))).toBe("café\nnoir");
  expect(await documentText(file("old.txt", Buffer.from("café", "latin1")))).toBe("café");
  await expect(documentText(file("b.txt", Buffer.from([1, 0, 2])))).rejects.toThrow(/not a text file/);
  await expect(documentText(file("e.md", " \n"))).rejects.toThrow(/no text/);
  await expect(documentText(file("l.txt", "x".repeat(MAX_DOC_CHARS + 1)))).rejects.toThrow(/200,001 characters/);
  for (const bad of ["not a zip", docx(p("x")).subarray(20)]) await expect(documentText(file("c.docx", bad))).rejects.toThrow(/not a Word document/);
  expect([countWords("It's a one-day sale."), countWords("你好世界") > 1]).toEqual([5, true]);
});

it.skipIf(spawnSync("pdftotext", ["-v"]).error)("says so when a PDF cannot be opened", async () => {
  await expect(documentText(file("x.pdf", "nope"))).rejects.toThrow(/could not be opened/);
});

it("gives a video the whole script, by where its words are", async () => {
  const script = `INT. KITCHEN\n${"Dinner is decided. ".repeat(3000)}\nTHE END`;
  const clip = await attach("Launch script.fountain", script);
  expect(clip).toMatchObject({ kind: "document", name: "Launch script.fountain", words: 9004 });
  expect(fs.readFileSync(clip.path, "utf8")).toContain("THE END");
  const spec = await attachContext(parseSpec({ prompt: "Launch script: make this video from the attached file." }), { clips: [{ id: clip.id, note: "word for word" }] }, async () => null);
  const brief = buildBrief(spec);
  for (const part of [clip.path, "9004 words", "word for word", "keep its words"]) expect(brief).toContain(part);
  const instruct = (s: typeof spec) => WORKFLOW[0]!.instruct!({ job: { spec: s } } as never);
  expect(instruct(spec)).toContain("attached a script or a plan");
  expect(instruct({ ...spec, clips: undefined })).not.toContain("attached a script");
});

it("refuses a script it cannot read, and keeps nothing of it", async () => {
  const before = fs.readdirSync(path.join(DATA_DIR, "uploads")).length;
  await expect(attach("notes.docx", "hello")).rejects.toThrow(/"notes.docx": That is not a Word document/);
  expect(fs.readdirSync(path.join(DATA_DIR, "uploads"))).toHaveLength(before);
  await expect(beginUpload({ name: "a.pdf", size: 21e6 })).rejects.toThrow(/over 20 MB/);
});

it("copies a script found on this computer, so changing the original changes nothing", async () => {
  const at = file("plan.md", "Three scenes.");
  const clip = await linkClip(at);
  expect(clip.linked).toBeUndefined();
  fs.writeFileSync(at, "Changed.");
  expect(fs.readFileSync(clip.path, "utf8")).toBe("Three scenes.\n");
});

it("designs a world from a script", async () => {
  const clip = await attach("bible.txt", "Pim is a fox who sells maps.");
  const job: Job = await createWorldBuild({ prompt: "bible: build the world in the attached file.", clips: [{ id: clip.id }] });
  const dir = await scaffoldWorld(job);
  expect(fs.readFileSync(path.join(dir, "reference/01.txt"), "utf8")).toContain("Pim is a fox");
  const prompt = buildWorldPrompt(job, dir);
  expect(prompt).toContain("## Their script or plan\n\n- `reference/01.txt` (\"bible.txt\")");
  expect(prompt).not.toContain("## Their pictures");
});
