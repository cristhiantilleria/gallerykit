import { NextResponse } from "next/server";
import { completeUpload } from "@/server/services/uploads";
import { adminRequest } from "@/web/admin-api";
import { handle } from "@/web/api";

export const POST = handle(async (request: Request, ctx: { params: Promise<{ id: string }> }) => {
  const admin = await adminRequest(request);
  const result = await completeUpload(admin, (await ctx.params).id);
  // Serverless hosts: nudge the job runner so processing starts without waiting for cron.
  if (process.env.JOB_RUNNER_MODE === "tick") {
    const { after } = await import("next/server");
    after(async () => {
      const { runForBudget } = await import("@/server/jobs/runner");
      await runForBudget(50_000).catch(() => {});
    });
  }
  return NextResponse.json(result);
});
