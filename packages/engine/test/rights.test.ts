import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { rightsOf } from "../src/rights";

const project = (media: object[], html: string) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rights-"));
  fs.mkdirSync(path.join(dir, ".media"));
  fs.writeFileSync(path.join(dir, ".media/free-media.jsonl"), media.map((m) => JSON.stringify(m)).join("\n") + "\n{cut");
  fs.writeFileSync(path.join(dir, "index.html"), html);
  return dir;
};

it("warns about the track that is used, not the one it replaced", () => {
  const dir = project(
    [
      { file: "assets/bgm/track.wav", title: "Sonata", creator: "B", license: "cc-by-sa 4.0", provider: "openverse" },
      { file: "assets/bgm/track.wav", license: "generated", provider: "musicgen" },
    ],
    '<audio src="assets/bgm/track.wav">',
  );
  const { credits, limits } = rightsOf(dir);
  expect(credits).toEqual([]);
  expect(limits).toMatchObject([{ what: "The music", why: expect.stringMatching(/non-commercial/) }]);
});

it("gives the credits a licence asks for, and only for what is in the video", () => {
  const dir = project(
    [
      { file: "assets/images/a.jpg", title: "Desk", creator: "Ann", license: "cc-by 2.0", source: "https://x.test/1", provider: "openverse" },
      { file: "assets/images/unused.jpg", title: "No", license: "cc-by 2.0", provider: "openverse" },
      { file: "assets/sfx/pop.wav", title: "pop", license: "cc0", provider: "kenney" },
      { file: "assets/bgm/nc.mp3", title: "Song", creator: "Bo", license: "cc-by-nc 3.0", provider: "openverse" },
    ],
    "a.jpg pop.wav nc.mp3",
  );
  const { credits, limits } = rightsOf(dir);
  expect(credits).toEqual(['"Desk" by Ann · CC BY 2.0 · https://x.test/1', '"Song" by Bo · CC BY-NC 3.0']);
  expect(limits).toHaveLength(1);
});

it("has nothing to say about a project with no record", () => {
  expect(rightsOf("/nowhere")).toEqual({ credits: [], limits: [] });
});
