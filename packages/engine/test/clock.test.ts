import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRunClock } from "../src/clock";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("createRunClock", () => {
  it("fires once the limit is worked through", () => {
    const expire = vi.fn();
    createRunClock(1_000, expire);
    vi.advanceTimersByTime(999);
    expect(expire).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(expire).toHaveBeenCalledOnce();
  });

  it("does not count time spent paused", () => {
    // The measured failure: 58 minutes of work and 32 of waiting hit a 90-minute limit.
    const expire = vi.fn();
    const clock = createRunClock(90, expire);
    vi.advanceTimersByTime(40);
    clock.pause();
    vi.advanceTimersByTime(500);
    expect(expire).not.toHaveBeenCalled();
    expect(clock.remaining()).toBe(50);
    clock.resume();
    vi.advanceTimersByTime(49);
    expect(expire).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(expire).toHaveBeenCalledOnce();
  });

  it("stays paused until every overlapping wait has ended", () => {
    const expire = vi.fn();
    const clock = createRunClock(100, expire);
    clock.pause();
    clock.pause();
    clock.resume();
    vi.advanceTimersByTime(1_000);
    expect(expire).not.toHaveBeenCalled();
    clock.resume();
    clock.resume(); // unmatched: ignored
    vi.advanceTimersByTime(100);
    expect(expire).toHaveBeenCalledOnce();
  });

  it("never fires after clear, even if a wait ends later", () => {
    const expire = vi.fn();
    const clock = createRunClock(100, expire);
    clock.pause();
    clock.clear();
    clock.resume();
    vi.advanceTimersByTime(1_000);
    expect(expire).not.toHaveBeenCalled();
  });
});
