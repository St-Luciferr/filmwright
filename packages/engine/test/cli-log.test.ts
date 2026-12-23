import { describe, expect, it } from "vitest";
import { quietCliLog } from "../src/cli-log";

const collect = (lines: string[]) => {
  const out: string[] = [];
  const log = quietCliLog((l) => out.push(l));
  lines.forEach(log);
  return out;
};

describe("quietCliLog", () => {
  it("reduces a whole capture to one line per 10%", () => {
    const lines: string[] = [];
    for (let i = 1; i <= 5400; i++) {
      lines.push(`@hf-progress {"code":"capture","done":${i},"total":5400,"pct":25}`);
      lines.push(`  ██████░░░░░░░░░░░░░░░░░░░  25%  Streaming frame ${i}/5400 (4 workers)`);
    }
    const out = collect(lines);
    expect(out).toHaveLength(11);
    expect(out[0]).toBe("Render capture: 0% (1/5400)");
    expect(out.at(-1)).toBe("Render capture: 100% (5400/5400)");
  });

  it("starts again for each phase and names the ones with nothing to count", () => {
    expect(
      collect([
        '@hf-progress {"code":"compile","pct":5}',
        '@hf-progress {"code":"compile","pct":5}',
        '@hf-progress {"code":"capture","done":10,"total":10,"pct":80}',
        '@hf-progress {"code":"encode","done":10,"total":10,"pct":90}',
      ]),
    ).toEqual(["Render compile…", "Render capture: 100% (10/10)", "Render encode: 100% (10/10)"]);
  });

  it("drops trace and npm notices but passes anything it does not recognise", () => {
    expect(
      collect([
        '[INFO] [Render:trace] {"phase":"pipeline"}',
        "npm notice run npx",
        "@hf-progress {broken",
        "✗ Render failed: Chrome crashed",
        "[ERROR] [Render:trace-ish] keep me",
      ]),
    ).toEqual([
      "@hf-progress {broken",
      "✗ Render failed: Chrome crashed",
      "[ERROR] [Render:trace-ish] keep me",
    ]);
  });
});
