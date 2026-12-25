import { expect, it } from "vitest";
import { startChoices, whenText } from "../lib/when";

const at = (day: number, hour: number) => new Date(2026, 5, day, hour);
const plain = (s: string) => s.replace(/\u202f/g, " ");

it("says when in the words people use", () => {
  const now = at(10, 15);
  expect(plain(whenText(at(10, 23).toISOString(), now))).toMatch(/^tonight at 11:00/);
  expect(plain(whenText(at(11, 3).toISOString(), now))).toMatch(/^tomorrow at 3:00/);
  expect(whenText(at(14, 9).toISOString(), now)).toMatch(/^on Sun, Jun 14 at/);
});

it("offers only times to come, soonest first", () => {
  for (const hour of [0, 2, 12, 22, 23]) {
    const now = at(10, hour);
    const times = startChoices(now).map((c) => Date.parse(c.at));
    expect(times).toHaveLength(3);
    expect(times.every((t) => t > now.getTime())).toBe(true);
    expect(times).toEqual([...times].sort((a, b) => a - b));
  }
});
