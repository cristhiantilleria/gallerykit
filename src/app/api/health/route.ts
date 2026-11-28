import { NextResponse } from "next/server";
import { liveness } from "@/server/services/health";

/** Liveness for load balancers and uptime monitors. Exposes no details. */
export async function GET() {
  const ok = await liveness();
  return NextResponse.json(
    { status: ok ? "ok" : "unavailable" },
    { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
