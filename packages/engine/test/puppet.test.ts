import "../character/puppet.js";
import { describe, expect, it } from "vitest";

// The kit is a browser script that hangs itself on the global object.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const P = (globalThis as any).Puppet;
const H = 600;
const body = P.make({ height: H });
const times = (from: number, to: number, step = 1 / 30) => Array.from({ length: Math.round((to - from) / step) }, (_, i) => from + i * step);
const numbers = (v: unknown): number[] =>
  typeof v === "number" ? [v] : v && typeof v === "object" ? Object.values(v).flatMap(numbers) : [];

describe("the movement kit", () => {
  it.each([1, -1])("walks to its mark with planted feet that never slide (direction %i)", (dir) => {
    const walk = { from: 500, to: 500 + dir * 900, start: 0.3, height: H };
    const at = (t: number) => {
      const w = P.walk(t, walk);
      return { ...w, J: body.solve({ x: w.x, y: 800, facing: w.facing, pose: w.pose }) };
    };
    const { end } = at(0);
    for (const foot of ["footL", "footR"]) {
      for (const t of times(0, end + 0.5)) {
        const a = at(t).J[foot], b = at(t + 0.001).J[foot];
        // Down now and a moment later: it has not moved along the ground.
        const ground = at(0).J[foot].y;
        if (Math.abs(a.y - ground) < 0.01 && Math.abs(b.y - ground) < 0.01) expect(Math.abs(a.x - b.x)).toBeLessThan(0.6);
      }
    }
    const last = at(end + 0.1);
    expect(last.x).toBeCloseTo(walk.to, 5);
    expect(last.done).toBe(true);
    // Standing: both feet down, side by side.
    expect(last.J.footL.y).toBeCloseTo(at(0).J.footL.y, 5);
    expect(last.J.footR.y).toBeCloseTo(at(0).J.footL.y, 5);
    expect(Math.abs(last.J.footL.x - last.J.footR.x)).toBeLessThan(H * 0.15);
  });

  it("puts the hand on its target, leaning when it is out of reach", () => {
    const state = (x: number, y: number) => ({ x: 500, y: 800, facing: 1, pose: { turn: 1, armR: { to: { x, y }, reach: 1 } } });
    const near = body.solve(state(620, 420));
    expect([near.handR.x, near.handR.y]).toEqual([expect.closeTo(620, 0), expect.closeTo(420, 0)]);
    expect(near.lean).toBe(0);
    const far = body.solve(state(735, 440));
    expect(far.lean).toBeGreaterThan(3);
    expect([far.handR.x, far.handR.y]).toEqual([expect.closeTo(735, 0), expect.closeTo(440, 0)]);
    expect(body.solve(state(1500, 440)).missed).toBeGreaterThan(100);
  });

  it("keeps the feet down when the body crouches, and lifts them in a jump", () => {
    const stand = body.solve({ x: 0, y: 800 }), low = body.solve({ x: 0, y: 800, pose: { hip: [0, 0.1] } });
    expect(low.footL.y).toBeCloseTo(stand.footL.y, 5);
    expect(low.hip.y).toBeGreaterThan(stand.hip.y + 50);
    const top = body.solve({ x: 0, y: 800, pose: P.jump(0.22 + 0.25, { at: 0 }) });
    expect(top.footL.y).toBeLessThan(stand.footL.y - 100);
  });

  it("gives real numbers for every movement at every moment, the same each time", () => {
    for (const t of times(-0.5, 6)) {
      const pose = () => P.add(P.walk(t, { from: 0, to: 400, height: H }).pose, P.idle(t, 2), P.take(t, { at: 2 }), P.jump(t, { at: 3 }), {
        armL: { to: { x: 100, y: 300 }, reach: P.key(t, [[1, 0], [2, 1, "back"]]) },
      });
      const J = body.solve({ x: 0, y: 800, pose: pose() });
      expect(numbers(J).every(Number.isFinite)).toBe(true);
      expect(body.solve({ x: 0, y: 800, pose: pose() })).toEqual(J);
    }
  });

  it("overshoots on a spring, then settles", () => {
    const v = times(0, 5).map((t) => P.spring(t, [[0, 0], [0.5, 10]]));
    expect(Math.max(...v)).toBeGreaterThan(11);
    expect(v.at(-1)).toBeCloseTo(10, 1);
  });

  it("shapes the mouth from the words: shut on m and p, round on o, shut in the gaps", () => {
    const words = [{ text: "Maple", start: 1, end: 1.6 }, { text: "moon.", start: 2.2, end: 2.8 }];
    const all = times(0.9, 1.7).map((t) => P.speak(t, words));
    expect(Math.max(...all.map((m) => m.open))).toBeGreaterThan(0.7);
    expect(Math.min(...times(1.02, 1.2, 0.01).map((t) => P.speak(t, words).open))).toBeLessThan(0.1);
    expect(Math.min(...times(2.2, 2.8).map((t) => P.speak(t, words).wide))).toBeLessThan(-0.6);
    expect([P.speak(0, words).open, P.speak(1.95, words).open, P.speak(5, words).open]).toEqual([0, 0, 0]);
    const nepali = times(0, 1).map((t) => P.speak(t, [{ text: "नमस्ते", start: 0, end: 1 }]).open);
    expect(Math.max(...nepali)).toBeGreaterThan(0.4);
  });

  it("blinks now and then", () => {
    const shut = times(0, 30).filter((t) => P.blink(t, 4) > 0.5).length;
    expect(shut).toBeGreaterThan(10);
    expect(shut).toBeLessThan(90);
  });
});
