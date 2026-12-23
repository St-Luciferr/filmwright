import { NextResponse } from "next/server";
import { config } from "@filmwright/engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export type ClientConfig = {
  maxSeconds: number;
};

export async function GET(): Promise<NextResponse<ClientConfig>> {
  return NextResponse.json({ maxSeconds: config.maxSeconds });
}
