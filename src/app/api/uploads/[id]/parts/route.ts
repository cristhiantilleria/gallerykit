import { NextResponse } from "next/server";
import { uploadedParts } from "@/server/services/uploads";
import { currentAdmin } from "@/web/actor";
import { handle } from "@/web/api";
import { AppError } from "@/server/errors";

export const GET = handle(async (_request: Request, ctx: { params: Promise<{ id: string }> }) => {
  const admin = await currentAdmin();
  if (!admin) throw new AppError("unauthenticated", "Sign in again.");
  return NextResponse.json(await uploadedParts(admin, (await ctx.params).id));
});
