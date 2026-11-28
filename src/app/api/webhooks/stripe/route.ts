import { NextResponse } from "next/server";
import { AppError } from "@/server/errors";
import { handleStripeWebhook } from "@/server/services/commerce";
import { stripeConfigured } from "@/server/settings";

/** Stripe webhook. Reads the raw body for signature verification (ADR-0010). */
export async function POST(request: Request) {
  if (!stripeConfigured()) return new NextResponse("Not found", { status: 404 });
  const raw = await request.text();
  try {
    const result = await handleStripeWebhook(raw, request.headers.get("stripe-signature"));
    return NextResponse.json({ received: true, result });
  } catch (err) {
    if (err instanceof AppError && err.code === "validation")
      return new NextResponse("Invalid signature", { status: 400 });
    console.error("Stripe webhook failed", err);
    // 500 makes Stripe retry later; processing is idempotent.
    return new NextResponse("Webhook processing failed", { status: 500 });
  }
}
