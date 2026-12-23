import { describe, expect, it } from "vitest";
import { pinHyperframes } from "../src/cli-pin";

const V = "0.8.153";

describe("pinHyperframes", () => {
  it("refuses bare, latest and other-version calls, naming the pinned form", () => {
    for (const cmd of [
      "npx hyperframes check --json",
      "npx --yes hyperframes@latest snapshot . --at 1.5",
      `cd p && npx --yes hyperframes@${V} lint; npx -y hyperframes@0.8.181 timeline --json`,
      "(npx hyperframes)",
      "rtk npx hyperframes --version",
    ]) {
      const r = pinHyperframes(cmd, V);
      expect(r?.kind, cmd).toBe("deny");
      expect(r?.reason).toContain(`npx --yes hyperframes@${V}`);
    }
    expect(pinHyperframes("npx -y hyperframes@0.8.181 lint", V)?.reason).toContain(
      "`npx -y hyperframes@0.8.181`",
    );
  });

  it("lets pinned calls, and commands that are not the CLI, run", () => {
    expect(pinHyperframes(`npx --yes hyperframes@${V} check`, V)).toBeNull();
    expect(pinHyperframes(`npx hyperframes@${V} snapshot .`, V)).toBeNull();
    expect(pinHyperframes("npm run check", V)).toBeNull();
    expect(pinHyperframes("npx hyperframes-registry list", V)).toBeNull();
    expect(pinHyperframes("ls ~/.claude/skills/hyperframes", V)).toBeNull();
  });

  it("refuses skill updates and upgrades, even on the pinned version", () => {
    for (const cmd of [
      "npx hyperframes skills update product-launch-video 2>&1 | tail -5",
      "npx --yes hyperframes@latest upgrade --project .",
      `npx --yes hyperframes@${V} update`,
      `npx --yes hyperframes@${V} skills install general-video`,
    ]) {
      const r = pinHyperframes(cmd, V);
      expect(r?.kind, cmd).toBe("deny");
      expect(r?.reason).toContain("pinned for this run");
    }
    expect(pinHyperframes(`npx --yes hyperframes@${V} skills list`, V)).toBeNull();
  });
});
