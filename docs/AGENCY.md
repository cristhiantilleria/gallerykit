# GalleryKit for agencies

How to install, hand over and maintain GalleryKit for photographer clients. One installation per
photographer (Agency License: unlimited installations).

## What each client needs

|                                             | Who usually pays                      | Typical cost                       |
| ------------------------------------------- | ------------------------------------- | ---------------------------------- |
| A small server (2 vCPU, 4 GB)               | Client, or you as part of a care plan | $5–15/month                        |
| A Cloudflare R2 bucket                      | Client (their photos, their account)  | ~$0.015/GB-month, no download fees |
| A subdomain, e.g. `gallery.theirstudio.com` | Client's existing domain              | —                                  |
| Stripe account (optional, to sell)          | Client                                | Stripe's fees only                 |
| SMTP (optional, to email clients)           | Client or you                         | Usually free tier                  |

Putting the bucket and Stripe in the **client's** name keeps ownership clear and makes handover
trivial.

## Install a client site (≈ 15 minutes)

1. **Bucket:** create a private R2 bucket and an Object Read & Write token for it. Add a CORS rule
   for `https://gallery.theirstudio.com` (see INSTALL.md § Set up the bucket).
2. **DNS:** point `gallery.theirstudio.com` (A record) at the server.
3. **Server:** copy the release bundle and run the installer:

   ```bash
   scp gallerykit-deploy-1.0.0.tar.gz root@server:/opt/
   ssh root@server
   cd /opt && tar xzf gallerykit-deploy-1.0.0.tar.gz && mv gallerykit-deploy-1.0.0 gallerykit
   cd gallerykit && GHCR_USER=<github user> GHCR_TOKEN=<token with read:packages> ./install.sh
   ```

   It asks for the domain and bucket details, generates every secret, starts GalleryKit with
   automatic HTTPS, runs the health checks and prints the one-time setup secret.

4. **Owner account:** open `https://gallery.theirstudio.com/setup` with the photographer and create
   their owner account together. Then invite yourself as an assistant (Settings → People with
   access) so you can help later without sharing their password.
5. **Brand it:** logo, colours, link back to their website (Settings → Your brand).
6. **Selling (optional):** add their Stripe keys to `.env`, restart (`docker compose up -d`), then
   Settings → Selling.

## Maintain it

On each server, in `/opt/gallerykit`:

```bash
./gk status            # version and containers
./gk doctor            # every integration, with fixes
./gk backup            # database backup to ./backups (photos are in the bucket)
./gk upgrade 1.1.0     # backs up, updates, migrates; rolls back automatically if unhealthy
```

Many sites at once: list them in `fleet.txt` (`<ssh-host> <folder>` per line) and run
`./fleet.sh status`, `./fleet.sh doctor` or `./fleet.sh "upgrade 1.1.0"` from your computer.

Suggested care-plan routine: weekly `./fleet.sh doctor`; upgrade within a week of each release;
nightly `./gk backup` via cron plus bucket replication (OPERATIONS.md).

## Hand over

If a client takes it in-house: transfer the server (or give them root access), the bucket and the
Stripe account are already theirs, and remove yourself from Settings → People with access.
Under the Agency License they may keep running their installation (LICENSE.md §4).

## Things clients ask

- **"Can I use my own domain?"** Yes: any subdomain of their site (DOMAINS.md).
- **"Do I have to replace my website?"** No. GalleryKit runs beside it; add a "Client galleries"
  link to their menu.
- **"Watermarks?"** Settings → Watermark, then tick "Watermark previews" per gallery.
- **"iPhone photos?"** Upload from Safari, or export as JPEG.
