import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { DEFAULT_GSAP, gsapUrl, normaliseGsap, projectGsap } from "../src/gsap";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "filmwright-gsap-"));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
let n = 0;
const project = (files: Record<string, string>) => {
  const dir = path.join(tmp, `p${n++}`);
  for (const [f, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), body);
  }
  return dir;
};
const tag = (url: string) => `<script src="${url}"></script>`;

describe("normaliseGsap", () => {
  it("moves every composition to the version index.html loads, whatever the CDN", () => {
    const dir = project({
      "index.html": tag(gsapUrl("3.14.2")),
      "compositions/frames/01.html": tag(gsapUrl("3.12.5")),
      "compositions/frames/02.html":
        tag("https://cdnjs.cloudflare.com/ajax/libs/gsap/3.12.2/gsap.min.js") +
        tag("https://unpkg.com/gsap@3.11.0/dist/SplitText.min.js"),
      "compositions/captions.html": tag(gsapUrl("3.14.2")),
    });
    expect(normaliseGsap(dir)).toEqual(["compositions/frames/01.html", "compositions/frames/02.html"]);
    const read = (f: string) => fs.readFileSync(path.join(dir, f), "utf8");
    expect(read("compositions/frames/01.html")).toBe(tag(gsapUrl("3.14.2")));
    expect(read("compositions/frames/02.html")).toBe(
      tag(gsapUrl("3.14.2")) + tag(gsapUrl("3.14.2", "SplitText.min.js")),
    );
    // Nothing left to do, so nothing is rewritten and no still goes stale.
    expect(normaliseGsap(dir)).toEqual([]);
  });

  it("leaves local copies and other libraries alone", () => {
    const body = tag("assets/gsap.min.js") + tag("https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.min.js");
    expect(normaliseGsap(project({ "index.html": body }))).toEqual([]);
  });

  it("falls back to the starter's version when index.html names none", () => {
    expect(projectGsap(project({ "index.html": "<div></div>" }))).toBe(DEFAULT_GSAP);
    expect(projectGsap(path.join(tmp, "missing"))).toBe(DEFAULT_GSAP);
  });
});
