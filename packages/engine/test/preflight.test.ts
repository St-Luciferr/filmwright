import { describe, expect, it } from "vitest";
import { missingTools } from "../src/preflight";

describe("missingTools", () => {
  it("names what is missing and says nothing when all is present", () => {
    expect(missingTools([process.execPath])).toBeNull();
    expect(missingTools(["no-such-tool-a", process.execPath, "no-such-tool-b"])).toMatch(
      /^no-such-tool-a and no-such-tool-b not found/,
    );
  });
});
