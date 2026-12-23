import { describe, expect, it } from "vitest";
import { studioLinkCode } from "../src/editor";

describe("studioLinkCode", () => {
  it("reads the access code from the link the preview prints", () => {
    const out = "  Studio    http://127.0.0.1:3320/?hf_key=1798063863.c4072202ea81#project/probe\n";
    expect(studioLinkCode(out)).toBe("1798063863.c4072202ea81");
  });

  it("finds none in the bare address older versions print", () => {
    expect(studioLinkCode("  Studio    http://localhost:3320/#project/probe\n")).toBeUndefined();
  });
});
