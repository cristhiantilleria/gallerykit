import { NextResponse } from "next/server";
import { safeEqual } from "@/server/crypto";
import { env } from "@/server/env";
import { runForBudget } from "@/server/jobs/runner";

export const maxDuration = 300;

/**
 * Serverless job runner (ADR-0005, mode "tick"). Call every minute from Vercel Cron or any
 * scheduler with `Authorization: Bearer $CRON_SECRET`.
 */
async function tick(request: Request) {
  const secret = env().CRON_SECRET;
  const auth = request.headers.get("authorization") ?? "";
  if (!secret || !safeEqual(auth, `Bearer ${secret}`))
    return new NextResponse("Unauthorized", { status: 401 });
  const budget = Math.min(
    Number(new URL(request.url).searchParams.get("budget") ?? 240_000),
    280_000,
  );
  const result = await runForBudget(budget);
  return NextResponse.json(result);
}

export const GET = tick;
export const POST = tick;
