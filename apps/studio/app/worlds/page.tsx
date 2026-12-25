import { blenderInstalled, listWorlds } from "@filmwright/engine";
import type { Metadata } from "next";
import { WorldsView } from "./worlds-view";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const metadata: Metadata = { title: "Story worlds" };

export default function WorldsPage() {
  return <WorldsView initial={listWorlds()} hasBlender={blenderInstalled()} />;
}
