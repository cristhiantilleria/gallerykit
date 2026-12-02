import { eq } from "drizzle-orm";
import Stripe from "stripe";
import { beforeAll, describe, expect, it } from "vitest";
import { hashToken } from "@/server/crypto";
import { db, t } from "@/server/db";
import { setEnvForTests } from "@/server/env";
import { uuidv7 } from "@/server/ids";
import type { Actor } from "@/server/policy";
import {
  createProduct,
  handleStripeWebhook,
  orderAccessToken,
  orderByAccessToken,
} from "@/server/services/commerce";
import { createGallery } from "@/server/services/galleries";
import { updateModules } from "@/server/services/studio";
import { makeOwner } from "../support/factories";

const WEBHOOK_SECRET = "whsec_test_secret_value";
let owner: Extract<Actor, { kind: "admin" }>;
let orderId: string;

function signed(event: Record<string, unknown>) {
  const payload = JSON.stringify(event);
  const header = Stripe.webhooks.generateTestHeaderString({ payload, secret: WEBHOOK_SECRET });
  return { payload, header };
}

const completed = (id = "evt_1") => ({
  id,
  object: "event",
  type: "checkout.session.completed",
  data: {
    object: {
      id: "cs_test_1",
      object: "checkout.session",
      payment_status: "paid",
      payment_intent: "pi_1",
      customer_details: { email: "buyer@example.com" },
    },
  },
});

beforeAll(async () => {
  owner = await makeOwner();
  const g = await createGallery(owner, { title: "Shop" });
  const productId = uuidv7();
  await db().insert(t.products).values({
    id: productId,
    name: "Full gallery",
    kind: "gallery_download",
    quality: "original",
    priceMinor: 9900,
    currency: "usd",
  });
  orderId = uuidv7();
  await db()
    .insert(t.orders)
    .values({
      id: orderId,
      number: "GK-TEST",
      galleryId: g.id,
      totalMinor: 9900,
      currency: "usd",
      stripeCheckoutSessionId: "cs_test_1",
      accessTokenHash: hashToken(orderAccessToken(orderId)),
    });
  await db()
    .insert(t.orderItems)
    .values({
      id: uuidv7(),
      orderId,
      productId,
      unitPriceMinor: 9900,
      productSnapshot: { name: "Full gallery", kind: "gallery_download", quality: "original" },
    });
});

describe("commerce module", () => {
  it("is off until the owner enables it, and needs Stripe configured", async () => {
    await expect(
      createProduct(owner, { name: "X", kind: "photo_download", quality: "web", price: 5 }),
    ).rejects.toMatchObject({ code: "module_disabled" });
    await expect(updateModules(owner, { commerce: true })).rejects.toMatchObject({
      code: "validation",
    });
    setEnvForTests({ STRIPE_SECRET_KEY: "sk_test_dummy", STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET });
    await updateModules(owner, { commerce: true });
    await expect(
      createProduct(owner, { name: "Digital", kind: "photo_download", quality: "web", price: 5 }),
    ).resolves.toBeTruthy();
  });

  it("rejects webhooks with a bad signature", async () => {
    const { payload } = signed(completed());
    await expect(handleStripeWebhook(payload, "t=1,v1=bad")).rejects.toMatchObject({
      code: "validation",
    });
    await expect(
      handleStripeWebhook(payload.replace("paid", "unpaid"), signed(completed()).header),
    ).rejects.toMatchObject({ code: "validation" });
  });

  it("fulfills once, even when Stripe delivers the event twice", async () => {
    const { payload, header } = signed(completed("evt_dup"));
    expect(await handleStripeWebhook(payload, header)).toBe("processed");
    expect(await handleStripeWebhook(payload, header)).toBe("duplicate");
    // A different event for the same session must not create a second grant either.
    const second = signed({
      ...completed("evt_other"),
      type: "checkout.session.async_payment_succeeded",
    });
    await handleStripeWebhook(second.payload, second.header);
    const grants = await db()
      .select()
      .from(t.downloadGrants)
      .where(eq(t.downloadGrants.orderId, orderId));
    expect(grants).toHaveLength(1);
    expect(grants[0]!.photoIds).toBeNull();
    expect(grants[0]!.quality).toBe("original");
    const receipt = await orderByAccessToken(orderAccessToken(orderId));
    expect(receipt?.order.status).toBe("fulfilled");
    expect(receipt?.order.customerEmail).toBe("buyer@example.com");
    const emails = await db().select().from(t.jobs).where(eq(t.jobs.type, "email.send"));
    expect(emails.filter((j) => j.idempotencyKey === `receipt:${orderId}`)).toHaveLength(1);
    // The photographer (settings contact email from setup) hears about the sale exactly once.
    const notices = emails.filter((j) => j.idempotencyKey === `sale-notice:${orderId}`);
    expect(notices).toHaveLength(1);
    expect(notices[0]!.payload).toMatchObject({
      template: "sale_made",
      to: "owner@example.com",
      data: { total: "$99.00", buyer: "buyer@example.com" },
    });
  });

  it("revokes downloads when the charge is refunded", async () => {
    const { payload, header } = signed({
      id: "evt_refund",
      object: "event",
      type: "charge.refunded",
      data: { object: { id: "ch_1", object: "charge", refunded: true, payment_intent: "pi_1" } },
    });
    await handleStripeWebhook(payload, header);
    const receipt = await orderByAccessToken(orderAccessToken(orderId));
    expect(receipt?.order.status).toBe("refunded");
    expect(receipt?.grant).toBeNull();
  });
});
