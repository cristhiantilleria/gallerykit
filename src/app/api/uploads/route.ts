import { NextResponse } from "next/server";
import { createUploadBatch } from "@/server/services/uploads";
import { adminRequest } from "@/web/admin-api";
import { handle } from "@/web/api";

export const POST = handle(async (request: Request) => {
  const admin = await adminRequest(request);
  return NextResponse.json(await createUploadBatch(admin, await request.json()));
});
