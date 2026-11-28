import { NextResponse } from "next/server";
import { signUploadParts } from "@/server/services/uploads";
import { adminRequest } from "@/web/admin-api";
import { handle } from "@/web/api";

export const POST = handle(async (request: Request, ctx: { params: Promise<{ id: string }> }) => {
  const admin = await adminRequest(request);
  const body = (await request.json()) as { parts?: number[] };
  return NextResponse.json(await signUploadParts(admin, (await ctx.params).id, body.parts ?? []));
});
