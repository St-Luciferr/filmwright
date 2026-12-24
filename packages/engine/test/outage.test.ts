import { expect, it } from "vitest";
import { MAX_OUTAGE_MS, isOutage, waitOutOutage } from "../src/outage";

it("knows a lost connection from the agent's own words", () => {
  expect(isOutage("API Error: Can't reach the API server — check your internet or DNS (EAI_AGAIN)")).toBe(true);
  expect(isOutage("API Error: 529 Overloaded")).toBe(true);
  expect(isOutage("API Error: 400 invalid_request_error")).toBe(false);
  expect(isOutage("The site showed a connection error, so I used stills.")).toBe(false);
  expect(isOutage("")).toBe(false);
});

it("waits, with longer gaps, until the API can be reached", async () => {
  const waits: number[] = [];
  let tries = 0;
  const ok = await waitOutOutage(Date.now(), new AbortController().signal, {
    reachable: async () => ++tries > 5,
    wait: async (ms) => void waits.push(ms),
  });
  expect(ok).toBe(true);
  expect(waits).toEqual([15_000, 30_000, 60_000, 120_000, 120_000, 120_000]);
});

it("gives up when the run is cancelled or the outage goes on too long", async () => {
  const abort = new AbortController();
  const never = async () => false;
  setTimeout(() => abort.abort(), 20);
  expect(await waitOutOutage(Date.now(), abort.signal, { reachable: never })).toBe(false);
  let now = 0;
  expect(
    await waitOutOutage(0, new AbortController().signal, {
      reachable: never,
      wait: async (ms) => void (now += ms),
      now: () => now,
    }),
  ).toBe(false);
  expect(now).toBeGreaterThan(MAX_OUTAGE_MS);
});
