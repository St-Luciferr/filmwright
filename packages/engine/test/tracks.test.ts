import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { pinHyperframes } from "../src/cli-pin";
import { config } from "../src/config";
import { missingTracks, silentRender, trackInstruction } from "../src/tracks";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "filmwright-tracks-"));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

const ALL = { narration: true, music: true, captions: true, aspect: "16:9", destination: "web" } as const;
const VOICE = '<audio id="v1" src="assets/voice/01.wav"></audio><audio id="v2" src="assets/voice/02.wav"></audio>';
const MUSIC = '<audio id="bgm" src="assets/bgm/track.wav"></audio>';
const CAPTIONS = '<div id="captions" data-track-kind="captions"></div>';

let n = 0;
function project(index: string): string {
  const dir = path.join(tmp, `p${n++}`);
  fs.mkdirSync(path.join(dir, "assets", "voice"), { recursive: true });
  for (const f of ["01.wav", "02.wav"]) fs.writeFileSync(path.join(dir, "assets", "voice", f), "a");
  fs.writeFileSync(path.join(dir, "index.html"), index);
  return dir;
}

describe("missingTracks", () => {
  it("passes a timeline that has everything", () => {
    expect(missingTracks(project(VOICE + MUSIC + CAPTIONS), ALL)).toBeNull();
  });

  it("names every absent track and how to add it", () => {
    const problem = missingTracks(project('<div data-composition-id="02-capture-the-flag"></div>'), ALL)!;
    expect(problem).toMatch(/no voiceover.*no music.*no captions track/);
    expect(problem).toContain("var GROUPS");
    expect(problem).toContain("y = 896px");
    expect(problem).toContain("do not rebuild them");
  });

  it("names a CLI command the version pin lets through", () => {
    expect(pinHyperframes(trackInstruction(ALL), config.hyperframesVersion)).toBeNull();
    expect(trackInstruction(ALL)).toContain("audio_meta.json");
  });

  it("asks only for what the brief wants", () => {
    const off = { ...ALL, narration: false, music: false, captions: false };
    expect(missingTracks(project(""), off)).toBeNull();
    expect(trackInstruction(off)).toBe("");
  });

  it("names a voice line that was recorded but never placed", () => {
    const one = VOICE.slice(0, VOICE.indexOf("</audio>"));
    expect(missingTracks(project(one + MUSIC + CAPTIONS), ALL)).toMatch(/not on the timeline: 02\.wav/);
  });

  it("accepts edited copies kept under other names", () => {
    const copies = '<audio id="a" src="assets/audio/voice-01.wav"></audio><audio id="b" src="assets/audio/music-title.wav"></audio>';
    expect(missingTracks(project(copies + CAPTIONS), ALL)).toBeNull();
  });

  it("does not count audio the mix leaves out, or anything commented out", () => {
    expect(missingTracks(project(VOICE.replaceAll(/ id="[^"]*"/g, "") + MUSIC + CAPTIONS), ALL)).toMatch(/no voiceover/);
    expect(missingTracks(project(`<!-- ${CAPTIONS} -->${VOICE}${MUSIC}`), ALL)).toMatch(/no captions/);
  });
});

describe("silentRender", () => {
  const video = (name: string, sound: boolean) => {
    const out = path.join(tmp, name);
    execFileSync("ffmpeg", [
      "-v", "error", "-y", "-f", "lavfi", "-i", "color=s=64x64:d=0.2",
      ...(sound ? ["-f", "lavfi", "-i", "sine=d=0.2"] : []), out,
    ]);
    return out;
  };

  it("fails a silent file only when the timeline has sound", () => {
    const silent = video("silent.mp4", false);
    expect(silentRender(project(VOICE), silent)).toMatch(/no audio track/);
    expect(silentRender(project(""), silent)).toBeNull();
    expect(silentRender(project(VOICE), video("sound.mp4", true))).toBeNull();
  });

  it("says nothing when the file cannot be probed", () => {
    expect(silentRender(project(VOICE), path.join(tmp, "absent.mp4"))).toBeNull();
  });
});
