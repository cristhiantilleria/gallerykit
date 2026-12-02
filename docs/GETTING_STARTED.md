# Getting started

Thanks for buying GalleryKit. This page takes you from purchase to a running gallery site in
about 15 minutes. You need:

- **A server:** a fresh Ubuntu 24.04 VPS with 2 vCPU and 4 GB RAM (Hetzner, DigitalOcean,
  Vultr, Linode, about $5–15 a month), and SSH access as root.
- **A domain:** a subdomain such as `gallery.yourstudio.com` that you can point at the server.
- **A bucket:** a Cloudflare R2 account (free to start). Other S3-compatible storage works too.
- **Your GitHub account:** the one whose username you gave at checkout.

## 1. Accept the GitHub invitation

You'll get an email from GitHub inviting you to the GalleryKit organisation. Accept it. That gives
you read access to the source code, the releases and the server images.

## 2. Make a token for the server

The server needs a token that can only download the GalleryKit images.

1. Open [github.com/settings/tokens](https://github.com/settings/tokens) → **Generate new token
   (classic)**.
2. Note: `gallerykit server`. Expiration: **No expiration** (or a date you'll remember to renew).
3. Tick **only `read:packages`**. Generate, and copy the token somewhere safe for step 5.

## 3. Create the bucket

In Cloudflare: **R2 → Create bucket** (for example `gallery-photos`), then **Manage API tokens →
Create API token** with **Object Read & Write** for that bucket. Keep the access key ID, secret
access key and the S3 endpoint (`https://<account id>.r2.cloudflarestorage.com`).

Then the bucket's **Settings → CORS policy**:

```json
[
  {
    "AllowedOrigins": ["https://gallery.yourstudio.com"],
    "AllowedMethods": ["GET", "PUT"],
    "AllowedHeaders": ["*"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 3600
  }
]
```

## 4. Point the domain at the server

Add a DNS **A record**: `gallery` → your server's IPv4 address. On Cloudflare, set the proxy to
**DNS only** (grey cloud) so the server can get its HTTPS certificate.

## 5. Install

On the repository's **Releases** page, download the newest `gallerykit-deploy-<version>.tar.gz`,
then from your computer:

```bash
scp gallerykit-deploy-*.tar.gz root@YOUR_SERVER_IP:/opt/
ssh root@YOUR_SERVER_IP
```

On the server:

```bash
cd /opt && tar xzf gallerykit-deploy-*.tar.gz && rm gallerykit-deploy-*.tar.gz
mv gallerykit-deploy-* gallerykit && cd gallerykit
sudo ./install.sh
```

The installer asks for the domain, the bucket details and your GitHub username and token. It
installs Docker if needed, generates every secret, starts GalleryKit with HTTPS, schedules nightly
backups and checks that everything works. At the end it prints your address and a **one-time setup
secret**.

## 6. Create the owner account

Open `https://gallery.yourstudio.com/setup`, paste the setup secret and create the owner account.
The dashboard walks you through the rest: your brand, your first gallery and sharing it.

## Next

- **Sell downloads:** [INSTALL.md § Optional: selling](INSTALL.md#optional-selling-with-stripe)
- **Email links to clients:** [INSTALL.md § Optional: email](INSTALL.md#optional-email)
- **Day-to-day commands** (`./gk status`, `./gk doctor`, `./gk upgrade`):
  [OPERATIONS.md](OPERATIONS.md)
- **Installing for clients:** [AGENCY.md](AGENCY.md)
- **Something's wrong:** run `./gk doctor` first, then [TROUBLESHOOTING.md](TROUBLESHOOTING.md),
  or email **support@gallerykit.pics** with what it printed.
