/**
 * The editor route's contract: when a project may be edited by hand. The
 * engine is mocked — opening, closing and the edit ledger are covered there.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@filmwright/engine", () => {
  class EditorError extends Error {}
  class ProjectPathRefused extends Error {}
  return {
    EditorError,
    ProjectPathRefused,
    getJob: vi.fn(),
    jobsInProject: vi.fn(),
    projectPath: vi.fn(),
    editorState: vi.fn(),
    openEditor: vi.fn(),
    closeEditor: vi.fn(),
    readLedger: vi.fn(),
  };
});

import { EditorError, editorState, getJob, jobsInProject, openEditor, projectPath, readLedger } from "@filmwright/engine";
import { POST } from "@/app/api/jobs/[id]/editor/route";

const params = { params: Promise.resolve({ id: "j1" }) };
const post = () => new Request("http://studio.test/api/jobs/j1/editor", { method: "POST" });
const job = (over: Record<string, unknown>) =>
  vi.mocked(getJob).mockResolvedValue({ id: "j1", status: "succeeded", projectDir: "projects/x", ...over } as never);

beforeEach(() => {
  vi.clearAllMocks();
  job({});
  vi.mocked(jobsInProject).mockResolvedValue([] as never);
  vi.mocked(projectPath).mockResolvedValue("/abs/projects/x");
  vi.mocked(editorState).mockResolvedValue({ open: false });
  vi.mocked(readLedger).mockReturnValue({ pins: {}, removed: [], added: [], records: [] });
  vi.mocked(openEditor).mockResolvedValue({ url: "http://localhost:3320/#project/x", openedAt: "t" } as never);
});

describe("POST editor", () => {
  it("opens on a finished run", async () => {
    const res = await POST(post(), params);
    expect(res.status).toBe(200);
    // Framable only by this studio, under either local name.
    expect(openEditor).toHaveBeenCalledWith("/abs/projects/x", "j1", [
      "http://localhost",
      "http://127.0.0.1",
    ]);
  });

  it("opens at the pre-render gate, parked or live", async () => {
    for (const status of ["running", "awaiting-input"]) {
      job({ status, pending: { kind: "checkpoint", stage: "pre-render" } });
      expect((await POST(post(), params)).status).toBe(200);
    }
  });

  it("refuses while the run is still authoring", async () => {
    job({ status: "running" });
    const res = await POST(post(), params);
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/still working/);
    expect(openEditor).not.toHaveBeenCalled();
  });

  it("refuses at an earlier gate", async () => {
    job({ status: "running", pending: { kind: "checkpoint", stage: "storyboard" } });
    expect((await POST(post(), params)).status).toBe(409);
  });

  it("refuses when another run is live in the project", async () => {
    vi.mocked(jobsInProject).mockResolvedValue([{ id: "j2", status: "queued" }] as never);
    const res = await POST(post(), params);
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/queued/);
  });

  it("refuses adopted projects and re-render jobs", async () => {
    job({ status: "imported" });
    expect((await POST(post(), params)).status).toBe(409);
    job({ kind: "render" });
    expect((await POST(post(), params)).status).toBe(409);
  });

  it("names why the editor did not start", async () => {
    vi.mocked(openEditor).mockRejectedValue(new EditorError("No free port"));
    const res = await POST(post(), params);
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("No free port");
  });
});
