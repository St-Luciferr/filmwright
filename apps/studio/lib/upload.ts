import { MAX_CLIP_BYTES, PICK_SAMPLE, UPLOAD_CHUNK, type AttachedClip } from "@filmwright/engine/types";
import { ApiError, api, postJson } from "@/lib/api";

type Reply = { received: number; clip?: AttachedClip; error?: string };

/** Use a chosen or dropped file where it is, if the studio can find it on this computer. */
export async function linkPicked(file: File, signal: AbortSignal): Promise<AttachedClip | null> {
  try {
    const ends = new Blob([file.slice(0, PICK_SAMPLE), file.slice(Math.max(0, file.size - PICK_SAMPLE))]);
    const digest = await crypto.subtle.digest("SHA-256", await ends.arrayBuffer());
    const sample = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
    const clip = await api<Partial<AttachedClip>>("/api/uploads/link", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: file.name, size: file.size, modified: file.lastModified, sample }),
      signal,
    });
    return clip.id ? (clip as AttachedClip) : null;
  } catch (err) {
    // Too big to copy, so why it could not be used where it is, is the answer.
    if (file.size > MAX_CLIP_BYTES) throw err;
    // Otherwise copying it says what is wrong with the file, if anything is.
    return null;
  }
}

/**
 * Send a video in pieces, resuming where the server says it is.
 *
 * A piece that fails is retried a few times: the studio reloading in dev, or a
 * restart, should not cost the whole of a large file.
 */
export async function uploadClip(
  file: File,
  opts: { signal: AbortSignal; onStart: (id: string) => void; onProgress: (sent: number) => void },
): Promise<AttachedClip> {
  const { id } = await postJson<{ id: string }>("/api/uploads", { name: file.name, size: file.size });
  opts.onStart(id);
  let sent = 0;
  let failures = 0;
  for (;;) {
    opts.signal.throwIfAborted();
    let res: Response;
    let reply: Reply;
    try {
      res = await fetch(`/api/uploads/${id}?offset=${sent}`, {
        method: "PUT",
        headers: { "content-type": "application/octet-stream" },
        body: file.slice(sent, sent + UPLOAD_CHUNK),
        signal: opts.signal,
      });
      reply = (await res.json()) as Reply;
    } catch (err) {
      if (opts.signal.aborted || ++failures > 4) throw err;
      await new Promise((r) => setTimeout(r, failures * 700));
      continue;
    }
    if (!res.ok && res.status !== 409) throw new ApiError(reply.error ?? "The upload failed.", res.status);
    if (res.status === 409 && ++failures > 4) throw new ApiError("The upload could not carry on.", 409);
    if (res.ok) failures = 0;
    sent = reply.received;
    opts.onProgress(sent);
    if (reply.clip) return reply.clip;
  }
}
