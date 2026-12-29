"use client";

import type { Interaction, Stage } from "@filmwright/engine/types";
import { ChevronDown, ChevronRight, PauseCircle } from "lucide-react";
import { useState } from "react";
import { ArtifactView } from "@/components/app/artifact-view";
import { STAGE_LABEL } from "@/components/app/status";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/field";
import { ErrorBox } from "@/components/ui/feedback";
import { postJson } from "@/lib/api";
import { cn } from "@/lib/utils";
import { HandEdit } from "./hand-edit";
import { Storyboard, type FrameNotes } from "./storyboard";

const OTHER = "__other__";

function Artifact({ jobId, file }: { jobId: string; file: string }) {
  const [open, setOpen] = useState(true);

  return (
    <div className="overflow-hidden rounded-control border border-line bg-inset">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-1.5 px-3 py-2 text-left font-mono text-[12px] text-muted transition-colors hover:text-fg"
      >
        {open ? (
          <ChevronDown className="size-3.5 shrink-0" />
        ) : (
          <ChevronRight className="size-3.5 shrink-0" />
        )}
        {file}
      </button>
      {open && (
        <div className="max-h-96 overflow-auto border-t border-line px-3 py-2.5">
          <ArtifactView jobId={jobId} file={file} />
        </div>
      )}
    </div>
  );
}

/** The whole video as it is now, roughly drawn, with its sound and captions. */
function RoughFilm({ jobId }: { jobId: string }) {
  const [gone, setGone] = useState(false);
  if (gone) {
    return (
      <p className="rounded-control border border-line bg-inset px-3 py-2.5 text-[13px] text-muted">
        The rough film no longer matches the timeline. Open the editor below to watch it with your changes.
      </p>
    );
  }
  return (
    <div className="space-y-2">
      <h3 className="text-[13px] font-semibold text-fg">Watch the rough film</h3>
      <video
        className="max-h-[70vh] w-full rounded-card border border-line bg-black"
        src={`/api/jobs/${jobId}/film`}
        controls
        playsInline
        preload="metadata"
        onError={() => setGone(true)}
      >
        <track default kind="captions" label="Captions" src={`/api/jobs/${jobId}/publish?file=vtt`} />
      </video>
      <p className="text-[12px] text-subtle">
        Check the order, the timing and the sound, and that mouths follow the voices. The pictures get sharper in the finished video.
      </p>
    </div>
  );
}

/** The banner every decision card shares: what is waiting, and why. */
function DecisionHead({ label, parked }: { label: string; parked: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-warn/25 bg-warn-dim/40 px-4 py-2.5">
      <Badge tone="warn">{label}</Badge>
      <span className="flex items-center gap-1.5 text-[12.5px] text-warn">
        <PauseCircle className="size-3.5" />
        {parked ? "Waiting for you. It continues when you answer." : "Paused until you answer"}
      </span>
    </div>
  );
}

/**
 * The blocking decision card. This is the whole point of interactive mode, so
 * it sits above everything else on the page and states plainly that the run is
 * waiting.
 */
export function Decision({
  jobId,
  interaction,
  parked,
  building = false,
  characterOnly = false,
  add,
}: {
  jobId: string;
  interaction: Interaction;
  parked: boolean;
  /** Approving saves a story world, and that is the end of it. */
  building?: boolean;
  /** Of a world: only a character, whose expressions follow their look. */
  characterOnly?: boolean;
  /** Of a world: the one thing that is being made. */
  add?: "character" | "place";
}) {
  const questions = interaction.questions ?? [];
  const [choices, setChoices] = useState<Record<number, string>>({});
  const [other, setOther] = useState<Record<number, string>>({});
  const [notes, setNotes] = useState("");
  const [frameNotes, setFrameNotes] = useState<FrameNotes>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ q: number; option: number } | null>(null);

  async function send(body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      await postJson(`/api/jobs/${jobId}/answer`, body, "Could not send that.");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  }

  const shell =
    "overflow-hidden rounded-card border border-warn/30 bg-raised shadow-lg shadow-black/30";

  if (interaction.kind === "checkpoint") {
    const perFrame = Object.entries(frameNotes).filter(([, v]) => v.trim());

    // One change list the agent can act on: per-frame comments first, since
    // they name the file to edit, then anything about the piece as a whole.
    const compiled = [
      ...perFrame.map(([clipId, text]) => `- frame \`${clipId}\` — ${text.trim()}`),
      notes.trim() ? `- overall — ${notes.trim()}` : "",
    ]
      .filter(Boolean)
      .join("\n");

    return (
      <div className={shell}>
        <DecisionHead label={`review ${interaction.stage === "look" ? "the look" : interaction.stage === "world" ? (characterOnly ? "the character" : add ? `the ${add}` : "the characters and places") : (STAGE_LABEL[interaction.stage as Stage]?.[0] ?? "the scenes")}`} parked={parked} />
        <div className="space-y-3 p-4">
          <p className="whitespace-pre-line text-[14px] leading-relaxed text-fg">{interaction.summary}</p>

          {interaction.artifact && <Artifact jobId={jobId} file={interaction.artifact} />}

          {interaction.film && <RoughFilm jobId={jobId} />}

          {(interaction.stage === "pre-render" || interaction.stage === "look" || interaction.storyboard) && (
            <Storyboard
              jobId={jobId}
              manifest={interaction.storyboard ?? null}
              // If the automatic capture failed, the gate must not be a dead end.
              // Before the timeline is built there is nothing to capture.
              allowCapture={interaction.stage === "pre-render" || interaction.stage === "look"}
              title={interaction.stage === "world" ? (characterOnly ? "The look" : add ? `The ${add}` : "Characters and places") : interaction.stage === "expressions" ? "Expressions" : undefined}
              notes={frameNotes}
              onNote={(clipId, text) => setFrameNotes((n) => ({ ...n, [clipId]: text }))}
            />
          )}

          {interaction.stage === "pre-render" && <HandEdit job={{ id: jobId }} atGate />}

          <Textarea
            placeholder={
              interaction.stage === "pre-render"
                ? "Anything about the video as a whole (leave empty to approve)…"
                : interaction.stage === "look" || interaction.stage === "world"
                  ? "What should look different? Colours, pictures, characters, style (leave empty to approve)…"
                : interaction.stage === "expressions"
                  ? "What should change? An expression that is missing, wrong or not needed (leave empty to approve)…"
                : "Changes you want (leave empty to approve as-is)…"
            }
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />

          {error && <ErrorBox title="Could not send that">{error}</ErrorBox>}

          <div className="flex flex-wrap gap-2">
            {/* Approving moves on with the work as it is, so it would drop
                anything written here. With notes, asking for them is the action. */}
            <Button
              variant={compiled ? "secondary" : "primary"}
              loading={busy}
              disabled={Boolean(compiled)}
              title={compiled ? "Clear your notes to approve it as it is" : undefined}
              onClick={() => send({ decision: "approve" })}
            >
              {building && !(characterOnly && interaction.stage === "world") ? "Approve & save" : "Approve & continue"}
            </Button>
            <Button
              variant={compiled ? "primary" : "secondary"}
              disabled={busy || !compiled}
              onClick={() => send({ decision: "revise", notes: compiled })}
            >
              Request changes
              {perFrame.length > 0 &&
                ` (${perFrame.length} ${interaction.stage === "world" ? "design" : interaction.stage === "expressions" ? "expression" : "frame"}${perFrame.length === 1 ? "" : "s"})`}
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const ready = questions.every((_, i) => {
    const choice = choices[i];
    return choice && (choice !== OTHER || other[i]?.trim());
  });

  const optionClass = (picked: boolean) =>
    cn(
      "flex cursor-pointer gap-2.5 rounded-control border px-3 py-2.5 transition-colors",
      picked
        ? "border-accent/50 bg-accent-dim/40"
        : "border-line bg-inset hover:border-line-strong",
    );

  return (
    <div className={shell}>
      <DecisionHead label="needs your call" parked={parked} />
      <div className="space-y-5 p-4">
        {questions.map((q, qi) => (
          <div key={qi} className="space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-subtle">
              {q.header}
            </p>
            <p className="text-[14px] leading-relaxed text-fg">{q.question}</p>

            <div className="space-y-1.5">
              {q.options.map((opt, oi) => (
                <label
                  key={oi}
                  className={optionClass(choices[qi] === opt.label)}
                  onMouseEnter={() => opt.preview && setPreview({ q: qi, option: oi })}
                >
                  <input
                    type="radio"
                    name={`q${qi}`}
                    className="mt-1 size-3.5 shrink-0 accent-[var(--color-accent)]"
                    checked={choices[qi] === opt.label}
                    onChange={() => setChoices((c) => ({ ...c, [qi]: opt.label }))}
                  />
                  <span className="min-w-0">
                    <span className="block text-[13px] font-medium text-fg">
                      {opt.label}
                    </span>
                    {opt.description && (
                      <span className="mt-0.5 block text-[12px] leading-relaxed text-subtle">
                        {opt.description}
                      </span>
                    )}
                  </span>
                </label>
              ))}

              <label className={optionClass(choices[qi] === OTHER)}>
                <input
                  type="radio"
                  name={`q${qi}`}
                  className="mt-1 size-3.5 shrink-0 accent-[var(--color-accent)]"
                  checked={choices[qi] === OTHER}
                  onChange={() => setChoices((c) => ({ ...c, [qi]: OTHER }))}
                />
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-medium text-fg">
                    Something else
                  </span>
                  <input
                    type="text"
                    placeholder="Tell it what you want instead…"
                    value={other[qi] ?? ""}
                    onFocus={() => setChoices((c) => ({ ...c, [qi]: OTHER }))}
                    onChange={(e) => setOther((o) => ({ ...o, [qi]: e.target.value }))}
                    className="mt-1.5 h-8 w-full rounded-[6px] border border-line bg-base px-2.5 text-[13px] placeholder:text-subtle focus:border-accent focus:outline-none"
                  />
                </span>
              </label>
            </div>

            {preview?.q === qi && q.options[preview.option]?.preview && (
              <pre className="max-h-72 overflow-auto rounded-control border border-line bg-inset p-3 font-mono text-[11.5px] leading-relaxed text-muted">
                {q.options[preview.option]!.preview}
              </pre>
            )}
          </div>
        ))}

        {error && <ErrorBox title="Could not send that">{error}</ErrorBox>}

        <Button
          variant="primary"
          loading={busy}
          disabled={!ready}
          onClick={() =>
            send({
              answers: questions.map((_, i) =>
                choices[i] === OTHER ? other[i] : choices[i],
              ),
            })
          }
        >
          Send answer
        </Button>
      </div>
    </div>
  );
}
