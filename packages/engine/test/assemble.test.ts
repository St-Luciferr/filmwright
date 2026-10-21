import { describe, expect, it } from "vitest";
// @ts-expect-error — plain ESM helper with no type declarations
import { HOIST_MARK, approvedVideos, restoreVideos, videosUnderFrames } from "../../../scripts/assemble.mjs";

const clip = `<video id="f01-video" src="assets/a.mp4" data-frame-video="approved" data-start="0" data-duration="8" data-track-index="5"
  data-frame-video-x="0" data-frame-video-y="0" data-frame-video-width="1080" data-frame-video-height="1920" muted></video>`;

describe("assemble wrapper", () => {
  it("finds approved clips, skipping commented-out and unapproved ones", () => {
    const html = `<template><div>${clip}<!-- ${clip} --><video src="b.mp4"></video></div></template>`;
    expect(approvedVideos(html)).toEqual([clip]);
  });

  it("puts saved clips back at the assembler's marks, in order, and counts what it cannot", () => {
    const other = clip.replace("f01-video", "f01-b");
    const stripped = `<div>${HOIST_MARK}<p/>${HOIST_MARK}</div>`;
    expect(restoreVideos(stripped, [clip, other])).toEqual({
      html: `<div>${clip}<p/>${other}</div>`,
      restored: 2,
      missing: 0,
    });
    expect(restoreVideos(stripped, [clip]).missing).toBe(1);
  });

  it("moves full-canvas root clips ahead of the frames and leaves smaller ones", () => {
    const index = [
      `<div id="root" data-composition-id="main" data-width="1080" data-height="1920">`,
      `      <div id="el-01" class="scene"></div>`,
      `      <video id="full" class="clip"`,
      `        style="position:absolute;left:0px;top:0px;width:1080px;height:1920px;object-fit:cover"`,
      `      ></video>`,
      `      <video id="pip" class="clip"`,
      `        style="position:absolute;left:100px;top:300px;width:600px;height:400px;object-fit:cover"`,
      `      ></video>`,
      `</div>`,
    ].join("\n");
    const { html, moved } = videosUnderFrames(index);
    expect(moved).toBe(1);
    expect(html.indexOf('id="full"')).toBeLessThan(html.indexOf('class="scene"'));
    expect(html.indexOf('id="pip"')).toBeGreaterThan(html.indexOf('class="scene"'));
    expect(videosUnderFrames(html).html).toBe(html);
  });
});
