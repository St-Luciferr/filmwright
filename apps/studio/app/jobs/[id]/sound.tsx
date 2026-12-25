"use client";

import { AUDIO_EXTS, type Job } from "@filmwright/engine/types";
import { Check, Music, Pause, Play, Search, Undo2, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/field";
import { ErrorBox } from "@/components/ui/feedback";
import { useToast } from "@/components/ui/toast";
import { api, postJson } from "@/lib/api";
import { duration } from "@/lib/format";
import { uploadClip } from "@/lib/upload";
import { cn } from "@/lib/utils";

type Sound = { title: string | null; level: number; off: boolean; original: boolean };
type Track = { id: string; title: string; seconds: number; feel: string; instruments: string; url: string };
/** What was picked, and how to send it. */
type Pick = { title: string; url?: string; send: { track: string } | { upload: string } | { original: true } };

const MOODS = ["Calm piano", "Upbeat", "Inspiring", "Corporate", "Funny", "Epic", "Dreamy", "Suspense", "Chill beat", "Sad"];
const LEVELS: [value: number | "off", label: string][] = [["off", "Off"], [-12, "Much quieter"], [-6, "Quieter"], [0, "As made"], [4, "Louder"], [8, "Much louder"]];

/** Change a finished video's music or its volume, for free. */
export function SoundPanel({ job }: { job: Job }) {
  const router = useRouter();
  const toast = useToast();
  const [sound, setSound] = useState<Sound | null | undefined>();
  const [query, setQuery] = useState("");
  const [tracks, setTracks] = useState<Track[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [picked, setPicked] = useState<Pick | null>(null);
  const [level, setLevel] = useState<number | "off">(0);
  const [busy, setBusy] = useState<"upload" | "save" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const asked = useRef(0);

  useEffect(() => {
    api<{ sound: Sound | null }>(`/api/jobs/${job.id}/sound`)
      .then(({ sound }) => {
        setSound(sound);
        if (sound) setLevel(sound.off ? "off" : sound.level);
      })
      .catch((err: Error) => setError(err.message));
  }, [job.id]);

  const now = sound ? (sound.off ? "off" : sound.level) : 0;
  const changed = picked !== null || level !== now;
  // A level set by an earlier change may be between the ones offered.
  const levels = LEVELS.some(([v]) => v === now) ? LEVELS : [...LEVELS, [now, "As now"] as [number, string]];

  async function search(text: string) {
    if (!text.trim()) return;
    const mine = ++asked.current;
    setQuery(text);
    setSearching(true);
    setError(null);
    try {
      const { tracks } = await api<{ tracks: Track[] }>(`/api/music?q=${encodeURIComponent(text)}`);
      if (mine === asked.current) setTracks(tracks);
    } catch (err) {
      if (mine === asked.current) setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (mine === asked.current) setSearching(false);
    }
  }

  function play(url: string) {
    const el = audio.current;
    if (!el) return;
    if (playing === url) return el.pause();
    el.src = url;
    setPlaying(url);
    el.play().catch((err: Error) => {
      // Choosing another track stops this one, which is not a failure.
      if (err.name === "AbortError") return;
      setPlaying(null);
      setError("That track could not be played. Try another one.");
    });
  }

  async function own(file: File) {
    setBusy("upload");
    setError(null);
    try {
      const clip = await uploadClip(file, { signal: new AbortController().signal, onStart: () => {}, onProgress: () => {} });
      setPicked({ title: file.name, url: URL.createObjectURL(file), send: { upload: clip.id } });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    setBusy("save");
    setError(null);
    audio.current?.pause();
    try {
      const next = await postJson<Job>(
        `/api/jobs/${job.id}/sound`,
        { ...picked?.send, ...(level !== now ? { level } : {}) },
        "The music could not be changed.",
      );
      toast.push("success", "Making the new version", "It takes a minute or two and costs nothing. The version you have is kept.");
      router.push(`/jobs/${next.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(null);
    }
  }

  if (sound === undefined && !error) return <p className="p-4 text-[13px] text-subtle">Loading…</p>;
  if (!sound) {
    return (
      <Card>
        <CardContent className="pt-5 text-[13px] leading-relaxed text-muted">
          {error ?? "This video has no music. To add some, write a note in Preview such as “Add calm piano music”."}
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Music</CardTitle>
        <p className="mt-0.5 text-[12.5px] leading-relaxed text-subtle">
          Change it here for free. It gets quieter under the voice just as the first one did.
        </p>
      </CardHeader>
      <CardContent className="space-y-5 pt-0">
        <audio ref={audio} onPause={() => setPlaying(null)} onEnded={() => setPlaying(null)} />

        <div className="flex flex-wrap items-center gap-3 rounded-control border border-line bg-inset px-3 py-2.5">
          <Music className="size-4 shrink-0 text-accent" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-medium text-fg">
              {picked ? picked.title : (sound.title ?? (sound.original ? "The music it was made with" : "Your music"))}
            </p>
            <p className="text-[12px] text-subtle">{picked ? "Will replace the music it has now" : "Playing now"}</p>
          </div>
          {picked?.url && (
            <Button type="button" size="icon" variant="ghost" aria-label={playing === picked.url ? "Pause" : "Play your choice"} onClick={() => play(picked.url!)}>
              {playing === picked.url ? <Pause /> : <Play />}
            </Button>
          )}
          {picked ? (
            <Button type="button" size="sm" variant="ghost" onClick={() => setPicked(null)}>Keep the old one</Button>
          ) : (
            !sound.original && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setPicked({ title: "The music it was made with", send: { original: true } })}
              >
                <Undo2 />
                Back to the first music
              </Button>
            )
          )}
        </div>

        <fieldset className="space-y-2">
          <legend className="text-[13px] font-medium text-fg">Volume</legend>
          <div className="flex flex-wrap gap-1.5">
            {levels.map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={level === value}
                onClick={() => setLevel(value)}
                className={cn(
                  "rounded-full border px-3 py-1 text-[12.5px] transition-colors",
                  level === value ? "border-accent/50 bg-accent-dim/50 text-fg" : "border-line bg-inset text-muted hover:border-line-strong hover:text-fg",
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </fieldset>

        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[13px] font-medium text-fg">Find another track</p>
            <Button type="button" size="sm" variant="secondary" loading={busy === "upload"} onClick={() => input.current?.click()}>
              {busy !== "upload" && <Upload />}
              Use my own
            </Button>
            <input
              ref={input}
              type="file"
              hidden
              accept={["audio/*", ...AUDIO_EXTS].join(",")}
              aria-label="Use my own music"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void own(file);
              }}
            />
          </div>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void search(query);
            }}
          >
            <Input value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Mood or instrument" placeholder="A mood or an instrument, such as warm guitar" />
            <Button type="submit" variant="secondary" loading={searching} disabled={!query.trim()}>
              {!searching && <Search />}
              Search
            </Button>
          </form>
          <div className="flex flex-wrap gap-1.5">
            {MOODS.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => void search(m)}
                className="rounded-full border border-line bg-inset px-2.5 py-0.5 text-[12px] text-muted hover:border-line-strong hover:text-fg"
              >
                {m}
              </button>
            ))}
          </div>

          {tracks && (
            <ul className="max-h-80 divide-y divide-line overflow-y-auto rounded-control border border-line bg-inset">
              {!tracks.length && <li className="px-3 py-4 text-[13px] text-subtle">Nothing fits that. Try one mood, such as “happy”, or one instrument.</li>}
              {tracks.map((t) => {
                const chosen = picked !== null && "track" in picked.send && picked.send.track === t.id;
                return (
                  <li key={t.id} className="flex items-center gap-2 px-2 py-1.5">
                    <Button type="button" size="icon" variant="ghost" aria-label={`${playing === t.url ? "Pause" : "Play"} ${t.title}`} onClick={() => play(t.url)}>
                      {playing === t.url ? <Pause /> : <Play />}
                    </Button>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] text-fg">{t.title}</p>
                      <p className="truncate text-[12px] text-subtle">{[duration(t.seconds * 1000), t.feel, t.instruments].filter(Boolean).join(" · ")}</p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant={chosen ? "primary" : "secondary"}
                      aria-pressed={chosen}
                      aria-label={`Choose ${t.title}`}
                      onClick={() => setPicked({ title: t.title, url: t.url, send: { track: t.id } })}
                    >
                      {chosen && <Check />}
                      {chosen ? "Chosen" : "Choose"}
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
          {tracks && tracks.length > 0 && (
            <p className="text-[12px] text-subtle">
              By Kevin MacLeod. Free to use, also commercially, with a credit, which is written for you under Publish.
            </p>
          )}
        </div>

        {error && <ErrorBox title="That did not work">{error}</ErrorBox>}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="primary" disabled={!changed || busy !== null} loading={busy === "save"} onClick={save}>
            {busy === "save" ? "Fetching the music…" : "Make a new version"}
          </Button>
          <span className="text-[12px] text-subtle">Free. No AI is used, and this version is kept.</span>
        </div>
      </CardContent>
    </Card>
  );
}
