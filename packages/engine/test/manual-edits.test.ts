import { describe, expect, it } from "vitest";
import {
  applyLedger,
  diffTimeline,
  emptyLedger,
  mergeLedger,
  sameMarkup,
  stripEditorIds,
} from "../../../scripts/lib/manual-edits.mjs";

const index = (body: string) => `<!doctype html>
<html><body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="28" data-width="1080" data-height="1920">
${body}
    </div>
</body></html>
`;

const scene = (n: string, start: number, dur: number) =>
  `      <div id="el-${n}" class="scene" data-composition-id="${n}" data-composition-src="compositions/frames/${n}.html" data-start="${start}" data-duration="${dur}" data-track-index="1"></div>`;
const bgm = `      <audio id="el-bgm" src="assets/bgm/track.wav" data-start="0" data-duration="28" data-track-index="11" data-volume="0.12"></audio>`;
const clip = (start: number) =>
  `      <video id="f02-video" src="assets/b.mp4" muted class="clip" data-start="${start}" data-duration="4.5" data-track-index="2005"></video>`;

const assembled = index([scene("01-a", 0, 8), scene("02-b", 8, 4.5), clip(8), bgm].join("\n"));

describe("manual edits", () => {
  it("treats what opening the editor does to a file as no change", () => {
    const opened = assembled
      .replace("<!doctype", "<!DOCTYPE")
      .replace(/<(div|video|audio) id=/g, '<$1 data-hf-id="hf-x1" id=')
      .replace(/\n\s+/g, "\n");
    expect(sameMarkup(assembled, opened)).toBe(true);
    expect(sameMarkup(assembled, opened.replace('data-start="8" data-duration="4.5" data-track-index="2005"', 'data-start="9" data-duration="4.5" data-track-index="2005"'))).toBe(false);
    expect(stripEditorIds(opened)).not.toContain("data-hf-id");
  });

  it("describes moves, trims, volume, deletions and additions", () => {
    const edited = index(
      [
        scene("01-a", 0, 8),
        scene("02-b", 8, 4),
        clip(9.01),
        `      <video id="f02-video-2" src="assets/b.mp4" muted class="clip" data-start="11" data-duration="2" data-track-index="2005"></video>`,
      ].join("\n"),
    );
    const diff = diffTimeline(assembled, edited);
    expect(diff.changes).toEqual([
      "`el-02-b` lasts 4s (was 4.5s)",
      "`f02-video` starts 9.01s (was 8s)",
      "added video `f02-video-2` at 11s",
      "removed `el-bgm`",
    ]);
    expect(diff.pins).toEqual({
      "el-02-b": { "data-duration": "4" },
      "f02-video": { "data-start": "9.01" },
    });
    expect(diff.removed).toEqual(["el-bgm"]);
    expect(diff.added[0]).toMatchObject({ id: "f02-video-2", after: "f02-video" });
  });

  it("puts the edits back into a fresh assembly", () => {
    const edited = index(
      [
        scene("01-a", 0, 8),
        scene("02-b", 8, 4),
        clip(9.01),
        `      <video id="f02-video-2" src="assets/b.mp4" muted class="clip" data-start="11" data-duration="2" data-track-index="2005"></video>`,
      ].join("\n"),
    );
    const ledger = mergeLedger(emptyLedger(), diffTimeline(assembled, edited));
    const { html, applied } = applyLedger(assembled, ledger);
    expect(applied).toHaveLength(4);
    // Re-assembling and re-applying lands on exactly the person's timeline.
    expect(diffTimeline(edited, html).changes).toEqual([]);
    // And applying twice changes nothing more.
    expect(applyLedger(html, ledger).html).toBe(html);
    expect(html).not.toContain("el-bgm");
  });

  it("lets a later edit win, and undoes an add that is deleted again", () => {
    const first = index([scene("01-a", 0, 8), scene("02-b", 8, 4.5), clip(9), bgm,
      `      <video id="split" src="assets/b.mp4" data-start="11" data-duration="1"></video>`].join("\n"));
    let ledger = mergeLedger(emptyLedger(), diffTimeline(assembled, first));
    const second = index([scene("01-a", 0, 8), scene("02-b", 8, 4.5), clip(10), bgm].join("\n"));
    ledger = mergeLedger(ledger, diffTimeline(first, second));
    expect(ledger.pins).toEqual({ "f02-video": { "data-start": "10" } });
    expect(ledger.added).toEqual([]);
    expect(ledger.removed).toEqual([]);
  });

  it("reports an edit whose element the assembly no longer has", () => {
    const ledger = { ...emptyLedger(), pins: { "el-09-gone": { "data-start": "3" } } };
    const { html, applied } = applyLedger(assembled, ledger);
    expect(html).toBe(assembled);
    expect(applied[0]).toMatch(/could not re-apply timing to `el-09-gone`/);
  });
});
