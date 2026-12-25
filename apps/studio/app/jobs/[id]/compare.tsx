"use client";

import type { Job } from "@filmwright/engine/types";
import { Columns2, Pause, Play } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { asked } from "@/lib/story";

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/** Two versions beside each other, played together. */
export function Compare({ versions, current }: { versions: Job[]; current: string }) {
  const playable = versions.filter((v) => v.videoPath);
  if (playable.length < 2) return null;
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button size="sm" variant="secondary" className="w-full">
          <Columns2 />
          Compare two versions
        </Button>
      </DialogTrigger>
      <DialogContent title="Compare versions" description="Both play together. The sound comes from the one you choose." className="max-w-4xl">
        <Pair versions={playable} current={current} />
      </DialogContent>
    </Dialog>
  );
}

function Pair({ versions, current }: { versions: Job[]; current: string }) {
  const at = Math.max(1, versions.findIndex((v) => v.id === current));
  const [ids, setIds] = useState([versions[at - 1]!.id, versions[at]!.id]);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [lengths, setLengths] = useState([0, 0]);
  const [heard, setHeard] = useState(1);
  const videos = useRef<(HTMLVideoElement | null)[]>([null, null]);
  const length = Math.max(...lengths);

  const each = (fn: (v: HTMLVideoElement) => void) => videos.current.forEach((v) => v && fn(v));
  const seek = (t: number) => {
    setTime(t);
    each((v) => (v.currentTime = Math.min(t, v.duration || t)));
  };
  const toggle = () => {
    if (playing) {
      each((v) => v.pause());
      return setPlaying(false);
    }
    if (time >= length - 0.1) seek(0);
    // One that is shorter waits on its last frame.
    each((v) => (v.ended || v.currentTime >= v.duration ? undefined : void v.play().catch(() => {})));
    setPlaying(true);
  };

  return (
    <div className="max-h-[75vh] space-y-4 overflow-y-auto p-5">
      <div className="grid grid-cols-2 gap-3">
        {ids.map((id, side) => {
          const v = versions.find((x) => x.id === id)!;
          return (
            <div key={side} className="space-y-2">
              <Select
                value={id}
                onValueChange={(next) => {
                  each((x) => x.pause());
                  setPlaying(false);
                  setTime(0);
                  each((x) => (x.currentTime = 0));
                  setIds((all) => all.map((old, i) => (i === side ? next : old)));
                }}
              >
                <SelectTrigger aria-label={side ? "Right version" : "Left version"}><SelectValue /></SelectTrigger>
                <SelectContent>
                  {versions.map((x) => <SelectItem key={x.id} value={x.id}>Version {x.version ?? 1}</SelectItem>)}
                </SelectContent>
              </Select>
              <video
                ref={(el) => { videos.current[side] = el; }}
                src={`/api/jobs/${id}/video`}
                muted={heard !== side}
                playsInline
                preload="auto"
                onLoadedMetadata={(e) => {
                  const d = e.currentTarget.duration;
                  setLengths((all) => all.map((old, i) => (i === side ? d : old)));
                }}
                onTimeUpdate={(e) => {
                  // The longer one leads, and the other is pulled along when it drifts.
                  if (lengths[side] !== length || (lengths[0] === lengths[1] && side)) return;
                  const t = e.currentTarget.currentTime;
                  setTime(t);
                  const other = videos.current[1 - side];
                  if (playing && other && t < other.duration - 0.2 && Math.abs(other.currentTime - t) > 0.15) other.currentTime = t;
                }}
                onEnded={() => lengths[side] === length && setPlaying(false)}
                className="max-h-[46vh] w-full rounded-control border border-line bg-black object-contain"
              />
              <p className="line-clamp-2 text-[12px] leading-snug text-subtle">
                {(v.version ?? 1) === 1 ? "The first one" : asked(v) || v.renderReason || "Rendered again"}
              </p>
              <Button size="sm" variant={heard === side ? "secondary" : "ghost"} aria-pressed={heard === side} onClick={() => setHeard(side)}>
                {heard === side ? "You hear this one" : "Hear this one"}
              </Button>
            </div>
          );
        })}
      </div>
      <div className="flex items-center gap-3">
        <Button size="icon" variant="primary" aria-label={playing ? "Pause both" : "Play both"} onClick={toggle}>
          {playing ? <Pause /> : <Play />}
        </Button>
        <input
          type="range"
          min={0}
          max={length || 1}
          step={0.05}
          value={Math.min(time, length || 1)}
          aria-label="Position"
          onChange={(e) => seek(Number(e.target.value))}
          className="flex-1 accent-[var(--color-accent)]"
        />
        <span className="tabular text-[12px] text-subtle">{clock(time)} / {clock(length)}</span>
      </div>
    </div>
  );
}
