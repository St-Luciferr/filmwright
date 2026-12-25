/** The unfinished new-video form, kept in this browser so that leaving the page loses nothing. */
const KEY = "filmwright.new-video";

export type Draft = { prompt: string; audience?: string; sourceUrl?: string; workflow?: string; aspect?: string; language?: string; seconds?: number | "auto" };

export function readDraft(): Draft | null {
  try {
    const draft = JSON.parse(localStorage.getItem(KEY) ?? "null") as Draft | null;
    return typeof draft?.prompt === "string" && draft.prompt.trim() ? draft : null;
  } catch {
    return null;
  }
}

export function saveDraft(draft: Draft | null): void {
  try {
    if (draft?.prompt.trim()) localStorage.setItem(KEY, JSON.stringify(draft));
    else localStorage.removeItem(KEY);
  } catch {
    // Storage can be full or switched off; the form works without it.
  }
}
