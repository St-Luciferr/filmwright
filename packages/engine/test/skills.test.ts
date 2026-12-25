import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("../src/config", () => import("./helpers/tmp-config"));
import { config } from "../src/config";
import { skillsReady, videoSkills, workflowGuide } from "../src/skills";

const write = (f: string) => {
  const p = path.join(config.skillsDir, f);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, "x");
};

describe("installed skills", () => {
  it("lets init install them on a machine that has none", () => {
    expect(skillsReady()).toBe(false);
    expect(workflowGuide("product-launch-video")).toMatch(/follow `\/hyperframes` alone/);
  });

  it("points at the folded reference, then at the skill when one exists", () => {
    write("hyperframes/SKILL.md");
    expect(skillsReady()).toBe(false); // too old to have the folded references
    write("hyperframes/references/motion.md");
    expect(skillsReady()).toBe(true);
    write("hyperframes/references/types/launch.md");
    expect(workflowGuide("product-launch-video")).toContain("references/types/launch.md");
    write("product-launch-video/SKILL.md");
    expect(workflowGuide("product-launch-video")).toBe("Its skill is `/product-launch-video`.");
  });

  it("shows a run only the skills written for HyperFrames", () => {
    const skill = (name: string, text: string) => {
      write(`${name}/SKILL.md`);
      fs.writeFileSync(path.join(config.skillsDir, name, "SKILL.md"), text);
    };
    for (const name of fs.readdirSync(config.skillsDir)) skill(name, "x");
    expect(videoSkills()).toBe("all"); // nothing recognised: hide nothing
    skill("hyperframes", "Make a video with HyperFrames");
    skill("media-use", "Media for a HyperFrames video");
    skill("blog-writer", "Write a blog post");
    fs.mkdirSync(path.join(config.skillsDir, "synced"), { recursive: true });
    expect(videoSkills()).toEqual(["hyperframes", "media-use"]);
    config.extraSkills.push("my-style");
    expect(videoSkills()).toContain("my-style");
    config.extraSkills.length = 0;
  });

  it("tells the agent what our own kinds are, and names only guides that exist", () => {
    write("hyperframes/references/types/explainer.md");
    const quiz = workflowGuide("quiz");
    expect(quiz).toMatch(/not a HyperFrames skill/);
    expect(quiz).toMatch(/countdown/);
    expect(quiz).toContain("references/types/explainer.md");
    expect(quiz).not.toContain("vertical.md");
  });
});
