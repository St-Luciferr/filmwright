import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@filmwright/engine", () => ({
  AutoRefused: class AutoRefused extends Error {},
  DeleteRefused: class DeleteRefused extends Error {},
  MAX_TITLE: 80,
  UNCHANGED: Symbol("unchanged"),
  deleteJob: vi.fn(),
  getJob: vi.fn(async () => ({ id: "j1", projectDir: "projects/x" })),
  renameProject: vi.fn(),
  switchToAuto: vi.fn(async () => ({ id: "j1", interactive: false })),
  updateJob: vi.fn(),
}));

import { AutoRefused, renameProject, switchToAuto } from "@filmwright/engine";
import { PATCH } from "@/app/api/jobs/[id]/route";

const patch = (body: unknown) =>
  PATCH(new Request("http://x/api/jobs/j1", { method: "PATCH", body: JSON.stringify(body) }), {
    params: Promise.resolve({ id: "j1" }),
  });

beforeEach(() => vi.clearAllMocks());

describe("PATCH /api/jobs/[id]", () => {
  it("switches a run to automatic", async () => {
    const res = await patch({ interactive: false });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ interactive: false });
    expect(switchToAuto).toHaveBeenCalledWith("j1");
    expect(renameProject).not.toHaveBeenCalled();
  });

  it("says so when the run cannot be switched", async () => {
    vi.mocked(switchToAuto).mockRejectedValueOnce(new AutoRefused("No."));
    const res = await patch({ interactive: false });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "No." });
  });

  it("does not turn asking on", async () => {
    expect((await patch({ interactive: true })).status).toBe(400);
    expect(switchToAuto).not.toHaveBeenCalled();
  });
});
