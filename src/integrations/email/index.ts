import "server-only";
import nodemailer, { type Transporter } from "nodemailer";
import { env } from "@/server/env";

let transport: Transporter | undefined;

export function emailConfigured(): boolean {
  return Boolean(env().SMTP_URL && env().EMAIL_FROM);
}

function transporter(): Transporter {
  transport ??= nodemailer.createTransport(env().SMTP_URL!);
  return transport;
}

export async function sendEmail(msg: { to: string; subject: string; text: string; html: string }) {
  if (!emailConfigured()) return { skipped: true as const };
  await transporter().sendMail({ from: env().EMAIL_FROM, ...msg });
  return { skipped: false as const };
}

export async function verifyEmail(): Promise<string | null> {
  if (!emailConfigured()) return "Not configured";
  try {
    await transporter().verify();
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );

/** Plain, brand-neutral templates; the studio name is the sender identity. */
export function renderTemplate(
  template: string,
  data: Record<string, unknown>,
  studioName: string,
) {
  const d = (k: string) => String(data[k] ?? "");
  const wrap = (body: string, cta?: { label: string; url: string }) =>
    `<div style="font-family:system-ui,sans-serif;max-width:520px;margin:auto;padding:24px;color:#1a1a1a;line-height:1.6">${body}${cta ? `<p style="margin:28px 0"><a href="${esc(cta.url)}" style="background:#1a1a1a;color:#fff;padding:12px 20px;text-decoration:none;border-radius:2px">${esc(cta.label)}</a></p><p style="font-size:13px;color:#666">Or open this link: ${esc(cta.url)}</p>` : ""}<p style="font-size:13px;color:#666;margin-top:32px">${esc(studioName)}</p></div>`;
  switch (template) {
    case "client_invite":
      return {
        subject: `Your photos are ready: ${d("galleryTitle")}`,
        text: `Hi ${d("clientName")},\n\nYour gallery "${d("galleryTitle")}" is ready. Open it here:\n${d("url")}\n${data.hasPin ? "\nYou'll need the PIN your photographer gave you.\n" : ""}\n— ${studioName}`,
        html: wrap(
          `<p>Hi ${esc(d("clientName"))},</p><p>Your gallery <strong>${esc(d("galleryTitle"))}</strong> is ready. Tap the heart on the photos you love, then press <em>Send my picks</em>.</p>${data.hasPin ? "<p>You'll need the PIN your photographer gave you.</p>" : ""}`,
          { label: "Open your gallery", url: d("url") },
        ),
      };
    case "selections_submitted":
      return {
        subject: `${d("clientName")} sent ${d("count")} picks from ${d("galleryTitle")}`,
        text: `${d("clientName")} sent ${d("count")} picks from "${d("galleryTitle")}".\n\nSee them: ${d("url")}`,
        html: wrap(
          `<p><strong>${esc(d("clientName"))}</strong> sent ${esc(d("count"))} picks from <strong>${esc(d("galleryTitle"))}</strong>.</p>`,
          { label: "See their picks", url: d("url") },
        ),
      };
    case "sale_made":
      return {
        subject: `You made a sale: ${d("total")} from ${d("galleryTitle")}`,
        text: `${d("buyer")} bought ${d("items")} from "${d("galleryTitle")}" for ${d("total")} (order ${d("number")}).\n\nSee your orders: ${d("url")}`,
        html: wrap(
          `<p><strong>${esc(d("buyer"))}</strong> bought ${esc(d("items"))} from <strong>${esc(d("galleryTitle"))}</strong> for <strong>${esc(d("total"))}</strong>.</p><p>Order ${esc(d("number"))}. The download was delivered automatically.</p>`,
          { label: "See your orders", url: d("url") },
        ),
      };
    case "order_receipt":
      return {
        subject: `Your download from ${studioName}`,
        text: `Thanks for your order ${d("number")}.\n\nDownload your photos: ${d("url")}`,
        html: wrap(`<p>Thanks for your order <strong>${esc(d("number"))}</strong>.</p>`, {
          label: "Download your photos",
          url: d("url"),
        }),
      };
    case "admin_invite":
      return {
        subject: `You've been invited to ${studioName}`,
        text: `You've been invited to manage galleries for ${studioName}.\n\nAccept: ${d("url")}`,
        html: wrap(
          `<p>You've been invited to manage galleries for <strong>${esc(studioName)}</strong>.</p>`,
          { label: "Accept invitation", url: d("url") },
        ),
      };
    default:
      throw new Error(`Unknown email template: ${template}`);
  }
}
