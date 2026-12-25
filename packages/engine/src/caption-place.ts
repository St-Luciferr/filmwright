import { ASPECTS, type VideoSpec } from "./types";

/**
 * Where captions go, and so where everything else may not.
 *
 * TikTok, Reels and Shorts draw the caption, the handle and their buttons over
 * the lower part of a vertical video. Captions used to go in the bottom 17%
 * whatever the video was for, which is underneath them. The area below is the
 * one all three leave clear, the same as `hyperframes check` warns about.
 *
 * Only for videos marked `phoneSafe` when they were requested: one laid out for
 * the old place would fail its check and be rebuilt to change a single word.
 */
export type CaptionPlace = false | "bottom" | "phone";

const PHONE_APPS = ["tiktok", "instagram-reels", "youtube-shorts"];

/** The clear area on 1080x1920, with the captions at the bottom of it. */
export const PHONE = { top: 288, captions: 1040, bottom: 1248, rail: 840, right: 888 } as const;

type Spec = Pick<VideoSpec, "aspect" | "destination" | "phoneSafe" | "captions">;

export const forPhoneApp = (spec: Omit<Spec, "captions">): boolean =>
  Boolean(spec.phoneSafe) && spec.aspect === "9:16" && PHONE_APPS.includes(spec.destination);

export const captionPlace = (spec: Spec): CaptionPlace =>
  !spec.captions ? false : forPhoneApp(spec) ? "phone" : "bottom";

/** Where the captions sit, for whoever writes them. */
export function captionPosition(spec: Spec): string {
  if (forPhoneApp(spec)) {
    return (
      `keep the text between y = ${PHONE.captions}px and y = ${PHONE.bottom}px, centred and at most ` +
      `${2 * (PHONE.right - 540)}px wide, because the apps draw their own buttons below and to the right of that`
    );
  }
  return `keep the text below y = ${Math.round(ASPECTS[spec.aspect].height * 0.83)}px`;
}

/**
 * Where text may sit, told to the storyboard and to the workers alike.
 *
 * Only the workers used to know, and they were held to the caption line even
 * with captions off: a line planned for the middle of a band at the bottom of
 * an uncaptioned end card was pushed up against the band's top edge.
 */
export function textAreaFor(spec: Spec): string {
  const { width, height } = ASPECTS[spec.aspect];
  if (forPhoneApp(spec)) {
    const bottom = spec.captions ? PHONE.captions : PHONE.bottom;
    return (
      `Captions: ${spec.captions ? "enabled" : "disabled"} — keep all text, and any shape it sits on, between ` +
      `y = ${PHONE.top}px and y = ${bottom}px, and left of x = ${PHONE.right}px where it is below y = ${PHONE.rail}px. ` +
      (spec.captions ? `The captions own y ${PHONE.captions}-${PHONE.bottom}; keep what is behind them plain. ` : "") +
      "The phone apps draw their own text and buttons over the rest: pictures and background fill the whole canvas, " +
      "but nothing the viewer must see goes there."
    );
  }
  if (spec.captions) {
    return (
      `Captions: enabled — keep all text, and any shape it sits on, above y = ${Math.round(height * 0.83)}px. ` +
      "The captions own the bottom 17%; only plain background continues below."
    );
  }
  const x = Math.round(width * 0.05);
  const y = Math.round(height * 0.05);
  return (
    `Captions: disabled — the full height is yours. Keep text inside x ${x}-${width - x}, ` +
    `y ${y}-${height - y}; backgrounds and shapes may run to the canvas edge.`
  );
}
