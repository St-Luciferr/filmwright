"use client";

import type { Planned } from "@filmwright/engine/types";
import { Mountain, UserRound } from "lucide-react";
import Link from "next/link";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { words } from "@/lib/format";

/** The page that makes one more character or place in a world. */
export const addLink = (worldId: string, kind: Planned["kind"], name?: string): string =>
  `/worlds/build?world=${worldId}&add=${kind === "cast" ? "character" : "place"}${name ? `&planned=${kind}/${name}` : ""}`;

/** After one is saved: the next one, while the person is at it. Read when shown, since others may be made by now. */
export function NextUp({ worldId }: { worldId: string }) {
  const [planned, setPlanned] = React.useState<Planned[]>([]);
  React.useEffect(() => {
    let here = true;
    // Without the list there are still the two buttons.
    api<{ planned: Planned[] }>(`/api/worlds/${worldId}`).then((r) => here && setPlanned(r.planned), () => {});
    return () => void (here = false);
  }, [worldId]);
  return (
    <div className="basis-full border-t border-line pt-3">
      <p className="mb-2 text-[12.5px] text-muted">{planned.length ? "Make the next one:" : "Or go on with this world:"}</p>
      <div className="flex flex-wrap gap-2">
        {planned.map((p) => (
          <Button key={`${p.kind}/${p.name}`} asChild size="sm" variant="secondary">
            <Link href={addLink(worldId, p.kind, p.name)} title={p.about}>{p.kind === "cast" ? <UserRound /> : <Mountain />}{words(p.name)}</Link>
          </Button>
        ))}
        <Button asChild size="sm" variant="ghost"><Link href={addLink(worldId, "cast")}>Another character</Link></Button>
        <Button asChild size="sm" variant="ghost"><Link href={addLink(worldId, "sets")}>Another place</Link></Button>
      </div>
    </div>
  );
}
