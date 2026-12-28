"use client";

import { VOICES, voiceAccent } from "@filmwright/engine/types";
import * as MenuPrimitive from "@radix-ui/react-dropdown-menu";
import { Check, ChevronDown, LoaderCircle, Play, Square } from "lucide-react";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { Menu, MenuContent, MenuItem, MenuLabel, MenuTrigger } from "@/components/ui/menu";
import { cn } from "@/lib/utils";

/** Choose a voice by ear: every one has a sample, in its own language. */
export function VoicePicker({
  provider,
  value,
  only,
  onChange,
}: {
  provider: string;
  /** Leaves out the voices it says no to. */
  only?: (id: string) => boolean;
  value: string;
  onChange: (id: string) => void;
}) {
  const [open, setOpen] = React.useState(false);
  const audio = React.useRef<HTMLAudioElement | null>(null);
  /** The sample asked for last. A slower one that arrives after it is not played. */
  const wanted = React.useRef<string | null>(null);
  const [now, setNow] = React.useState<{ id: string; state: "loading" | "playing" } | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const stop = React.useCallback(() => {
    wanted.current = null;
    if (audio.current) {
      audio.current.pause();
      URL.revokeObjectURL(audio.current.src);
      audio.current = null;
    }
    setNow(null);
  }, []);

  // Also when the provider changes: its voices are no longer on screen.
  React.useEffect(() => {
    setError(null);
    return stop;
  }, [provider, stop]);

  async function play(id: string) {
    const again = now?.id === id;
    stop();
    setError(null);
    if (again) return;
    wanted.current = id;
    setNow({ id, state: "loading" });
    try {
      const res = await fetch(`/api/voices/${id}`);
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error);
      const blob = await res.blob();
      if (wanted.current !== id) return;
      const sound = new Audio(URL.createObjectURL(blob));
      audio.current = sound;
      sound.onended = stop;
      await sound.play();
      if (wanted.current === id) setNow({ id, state: "playing" });
    } catch (err) {
      if (wanted.current !== id) return;
      stop();
      setError((err instanceof Error && err.message) || "The sample could not be played.");
    }
  }

  const voices = (VOICES[provider]?.voices ?? []).filter((v) => !only || only(v.id));
  const chosen = voices.find((v) => v.id === value);
  const icon = (id: string) => {
    const state = now?.id === id ? now.state : null;
    if (state === "loading") return <LoaderCircle className="animate-spin" />;
    return state === "playing" ? <Square className="fill-current text-accent" /> : <Play className="fill-current" />;
  };
  const action = (id: string, name: string) => `${now?.id === id ? "Stop" : "Listen to"} ${name}`;
  const problem = error && <p role="alert" className="px-2.5 py-1.5 text-[12px] leading-relaxed text-err">{error}</p>;

  return (
    <div>
      <div className="flex gap-2">
        <Menu
          modal={false}
          open={open}
          onOpenChange={(next) => {
            setOpen(next);
            setError(null);
            if (!next) stop();
          }}
        >
          <MenuTrigger
            aria-label={`Voice: ${chosen?.label ?? value}`}
            className="flex h-9 min-w-0 flex-1 items-center justify-between gap-2 rounded-control border border-line bg-inset px-3 text-sm text-fg transition-colors hover:border-line-strong focus:border-accent focus:outline-none"
          >
            <span className="truncate">{chosen?.label ?? value}</span>
            <ChevronDown className="size-4 shrink-0 text-subtle" />
          </MenuTrigger>
          <MenuContent align="start" className="max-h-80 min-w-72 w-[var(--radix-dropdown-menu-trigger-width)] overflow-y-auto">
            <MenuPrimitive.RadioGroup value={value} onValueChange={onChange}>
              {voices.map((v, i) => {
                const accent = voiceAccent(v.id);
                return (
                  <React.Fragment key={v.id}>
                    {(i === 0 || voiceAccent(voices[i - 1]!.id) !== accent) && <MenuLabel>{accent}</MenuLabel>}
                    <div className="flex items-center gap-1">
                      <MenuItem
                        aria-label={action(v.id, v.label.replace(" — ", ", "))}
                        className="size-8 shrink-0 justify-center px-0"
                        onSelect={(e) => {
                          // Listening is not choosing, so the list stays open.
                          e.preventDefault();
                          void play(v.id);
                        }}
                      >
                        {icon(v.id)}
                      </MenuItem>
                      <MenuPrimitive.RadioItem
                        value={v.id}
                        className={cn(
                          "flex min-w-0 flex-1 cursor-pointer select-none items-center justify-between gap-2 rounded-[6px] px-2.5 py-1.5 " +
                            "text-sm text-muted outline-none transition-colors data-[highlighted]:bg-raised data-[highlighted]:text-fg",
                          v.id === value && "text-fg",
                        )}
                      >
                        <span className="truncate">{v.label}</span>
                        <MenuPrimitive.ItemIndicator><Check className="size-3.5 text-accent" /></MenuPrimitive.ItemIndicator>
                      </MenuPrimitive.RadioItem>
                    </div>
                  </React.Fragment>
                );
              })}
            </MenuPrimitive.RadioGroup>
            {problem}
          </MenuContent>
        </Menu>
        {chosen && (
          <Button type="button" variant="secondary" size="icon" aria-label={action(chosen.id, "the chosen voice")} onClick={() => void play(chosen.id)}>
            {icon(chosen.id)}
          </Button>
        )}
      </div>
      {!open && problem}
      {provider === "edge" && (
        <p className="mt-1.5 text-[12px] leading-relaxed text-warn">
          Free, but unofficial: Microsoft has not clearly allowed these voices in ads or other commercial videos. For those, use a Kokoro voice.
        </p>
      )}
    </div>
  );
}
