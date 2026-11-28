import { NextResponse } from "next/server";
import { abortUpload } from "@/server/services/uploads";
import { adminRequest } from "@/web/admin-api";
import { handle } from "@/web/api";

export const POST = handle(async (request: Request, ctx: { params: Promise<{ id: string }> }) => {
  const admin = await adminRequest(request);
  await abortUpload(admin, (await ctx.params).id);
  return NextResponse.json({ ok: true });
});
