import { expect, it, vi } from "vitest";

vi.mock("@filmwright/engine", () => ({ SpecError: class extends Error {}, createWorldBuild: vi.fn(), plannedIn: vi.fn(), dropPlanned: vi.fn(), renameWorld: vi.fn(), deleteWorld: vi.fn() }));

import { SpecError, createWorldBuild, dropPlanned, plannedIn, renameWorld } from "@filmwright/engine";
import { GET, PATCH } from "@/app/api/worlds/[id]/route";
import { POST } from "@/app/api/worlds/route";
import { modelName, words } from "@/lib/format";
import { groupByProject } from "@/lib/projects";
import { summarise } from "@/lib/stats";

const post = (body: unknown) => POST(new Request("http://studio.test/api/worlds", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } }));

it("queues a world, and says what is wrong with a request", async () => {
  vi.mocked(createWorldBuild).mockResolvedValueOnce({ id: "w1" } as never);
  const made = await post({ prompt: "A bay" });
  expect([made.status, await made.json()]).toEqual([201, { id: "w1" }]);
  vi.mocked(createWorldBuild).mockRejectedValueOnce(new SpecError("A prompt is required."));
  const refused = await post({});
  expect([refused.status, await refused.json()]).toEqual([400, { error: "A prompt is required." }]);
});

it("keeps worlds out of the videos, but counts what they cost and that they are waiting", () => {
  const world = { id: "w", kind: "world", status: "awaiting-input", createdAt: "2026-01-01T00:00:00Z", projectDir: "projects/w", costUsd: 2 } as never;
  const done = { id: "d", kind: "world", status: "succeeded", createdAt: "2026-01-01T00:00:00Z", projectDir: "projects/d", costUsd: 1 } as never;
  expect(groupByProject([world, done])).toEqual([]);
  expect(summarise([world, done])).toMatchObject({ needsYou: 1, spendUsd: 3, succeeded: 0 });
});

it("names a design and a model for a person", () => {
  expect([words("watering-can"), modelName("claude-opus-5-6"), modelName("something")]).toEqual(["Watering can", "Claude Opus 5.6", "something"]);
});

it("lists what is still to be made in a world, and takes one off", async () => {
  const at = { params: Promise.resolve({ id: "w1" }) };
  const planned = [{ kind: "cast" as const, name: "otto", about: "An otter" }];
  vi.mocked(plannedIn).mockReturnValueOnce(planned).mockReturnValueOnce(null);
  const request = new Request("http://studio.test/api/worlds/w1");
  expect(await (await GET(request, at)).json()).toEqual({ planned });
  expect((await GET(request, at)).status).toBe(404);
  const patch = (body: unknown) => PATCH(new Request("http://studio.test/api/worlds/w1", { method: "PATCH", body: JSON.stringify(body), headers: { "content-type": "application/json" } }), at);
  vi.mocked(dropPlanned).mockReturnValueOnce(true).mockReturnValueOnce(false);
  expect([(await patch({ drop: "cast/otto" })).status, (await patch({ drop: "cast/otto" })).status]).toEqual([200, 404]);
  expect(vi.mocked(renameWorld)).not.toHaveBeenCalled();
});
