import { titleOf } from "@filmwright/engine/types";
import Link from "next/link";
import { Ago } from "@/components/app/ago";
import { StatusBadge } from "@/components/app/status";
import type { Project } from "@/lib/projects";

/** A video as a picture with its name: how people look for one they made. */
export function VideoTile({ project }: { project: Project }) {
  const { head, latest } = project;
  return (
    <Link
      href={`/jobs/${head.id}`}
      className="group block overflow-hidden rounded-card border border-line bg-raised transition-colors hover:border-line-strong"
    >
      <div className="relative flex aspect-[4/5] items-center justify-center bg-inset">
        {head.videoPath ? (
          <video
            src={`/api/jobs/${head.id}/video#t=0.5`}
            preload="metadata"
            muted
            playsInline
            className="size-full object-contain"
          />
        ) : (
          <span className="px-4 text-center text-[12px] text-subtle">No video yet</span>
        )}
        {latest.status !== "succeeded" && latest.status !== "imported" && (
          <StatusBadge status={latest.status} className="absolute right-2 top-2" />
        )}
      </div>
      <div className="p-3">
        <p className="line-clamp-2 text-[13px] font-medium leading-snug text-fg">{titleOf(latest)}</p>
        <p className="mt-1 text-[12px] text-subtle"><Ago iso={project.updatedAt} /></p>
      </div>
    </Link>
  );
}
