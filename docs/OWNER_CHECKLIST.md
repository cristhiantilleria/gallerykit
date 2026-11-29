# Your checklist: connect real services for testing

These steps connect GalleryKit on your Mac to real services, so uploads, payments and email can be
tested end to end. Everything here uses **test or free tiers**. Put values in `gallerykit/.env`
yourself — don't paste keys into chat.

When you've done a step, run this from the `gallerykit` folder and send the output:

```bash
pnpm gk:doctor
```

It never prints secrets. It tells you exactly what's wrong if something isn't set up right.

---

## Step 1 — Cloudflare R2 bucket (≈ 15 min, free)

1. Sign in at <https://dash.cloudflare.com> (create a free account if needed).
2. Left menu → **R2 Object Storage** → **Create bucket**. Name: `gallerykit-test`. Location: Automatic.
   Leave it **private** (don't enable public access).
3. Open the bucket → **Settings** → **CORS Policy** → **Add CORS policy** → paste:

   ```json
   [
     {
       "AllowedOrigins": ["http://localhost:3000"],
       "AllowedMethods": ["GET", "PUT"],
       "AllowedHeaders": ["*"],
       "ExposeHeaders": ["ETag"],
       "MaxAgeSeconds": 3600
     }
   ]
   ```

4. Back on the R2 overview → **Manage R2 API Tokens** → **Create API token**:
   - Permissions: **Object Read & Write**
   - Specify bucket: **gallerykit-test** only
   - Copy the **Access Key ID** and **Secret Access Key** (shown once), and your **account ID**
     (in the endpoint URL shown on the same page).
5. In `gallerykit/.env`, change the storage section to:

   ```bash
   STORAGE_DRIVER=s3
   S3_ENDPOINT=https://<your-account-id>.r2.cloudflarestorage.com
   S3_REGION=auto
   S3_BUCKET=gallerykit-test
   S3_ACCESS_KEY_ID=<access key id>
   S3_SECRET_ACCESS_KEY=<secret access key>
   ```

6. Run `pnpm gk:doctor`. You want a ✓ on **Storage** and **Bucket CORS**.

## Step 2 — Stripe test mode (≈ 10 min, free)

1. Sign in at <https://dashboard.stripe.com> (a new account starts in test mode; make sure the
   **Test mode** toggle is on).
2. **Developers** → **API keys** → copy the **Secret key** that starts with `sk_test_`.
3. Install the Stripe CLI (macOS): `brew install stripe/stripe-cli/stripe`, then `stripe login`.
4. Start forwarding webhooks to your local GalleryKit (leave this running in its own terminal):

   ```bash
   stripe listen --events checkout.session.completed,checkout.session.async_payment_succeeded,checkout.session.expired,charge.refunded --forward-to localhost:3000/api/webhooks/stripe
   ```

   It prints a signing secret starting with `whsec_`.

5. In `gallerykit/.env`:

   ```bash
   STRIPE_SECRET_KEY=sk_test_...
   STRIPE_WEBHOOK_SECRET=whsec_...
   ```

6. Restart `pnpm dev`, run `pnpm gk:doctor` (✓ on **Stripe**), then in the admin:
   **Settings → Selling → Turn on selling**, and add a product under **Orders**.
7. Buy something from a client gallery with Stripe's test card `4242 4242 4242 4242`, any future
   date, any CVC. You should land on a receipt page with a working download.

## Step 3 — Email (optional, ≈ 10 min, free)

Any SMTP provider works. Easiest for testing is a sandbox that catches mail instead of sending it,
such as Mailtrap (Email Testing → Inbox → SMTP credentials).

```bash
SMTP_URL=smtp://<username>:<password>@sandbox.smtp.mailtrap.io:2525
EMAIL_FROM="Lumen Studio <hello@example.com>"
```

Run `pnpm gk:doctor` (✓ on **Email**), then share a gallery with a client email and tick
"Email the link to them".

## Step 4 — A real server (optional, later)

When you want to test the production setup (Docker, automatic HTTPS): a small VPS (2 vCPU, 4 GB,
Ubuntu 24.04) and a subdomain pointing at it. Follow [INSTALL.md](INSTALL.md) § A, or give me
SSH access to a test server and I'll do it.

---

## Decisions only you can make

Reply with a short answer to each; "your call" is fine for any of them.

1. **License model** — how agencies pay: one price per site, or an agency pack for unlimited sites?
2. **Watermarks** on previews — needed in v1?
3. **iPhone HEIC photos** — support them, or ask photographers to upload JPEGs?
4. **Client identity** — link + optional PIN, or also confirm their email?
5. **Tax on sales** — support Stripe Tax, or leave tax to the photographer?

## Outside the code

- Ask a lawyer to review the libvips (LGPL) note in `THIRD_PARTY_NOTICES.md` before the first sale.
- Line up 3–5 web designers or agencies to try it.
