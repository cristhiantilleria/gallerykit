import { enter } from "@/web/entry";

export async function GET(_request: Request, ctx: { params: Promise<{ token: string }> }) {
  return enter("proofing", (await ctx.params).token);
}
