# Custom Domains and Existing Websites

Outline for the installer- and photographer-facing guide. Full step-by-step instructions with
screenshots are written in the commercial-readiness phase; the decisions below are fixed now.

## Recommended setup

Keep the existing website where it is. Point a **subdomain** at GalleryKit:

```
example.com            → existing site (Squarespace, WordPress, Webflow, Framer, Shopify, ...)
gallery.example.com    → GalleryKit
```

Set `APP_URL=https://gallery.example.com` and, in the admin, the return-to-website link to
`https://example.com`.

## DNS records

| Host      | Record                   | Value                                                      | When                                   |
| --------- | ------------------------ | ---------------------------------------------------------- | -------------------------------------- |
| `gallery` | `A` (and `AAAA` if IPv6) | VPS public IP                                              | Docker/Node on a VPS                   |
| `gallery` | `CNAME`                  | Target given by the platform (e.g., Vercel/Render/Railway) | Managed platforms                      |
| —         | `CAA` (optional)         | `0 issue "letsencrypt.org"`                                | If the domain already uses CAA records |

Notes for the guide: where to add records at common registrars and site builders (Squarespace
Domains, GoDaddy, Namecheap, Cloudflare); Cloudflare proxy mode should be "DNS only" during
initial certificate issuance with Caddy; propagation checks with `dig`.

Using the apex domain (`example.com`) for GalleryKit is possible only when the photographer has
no other site there.

## HTTPS

- Docker: the bundled Caddy obtains and renews Let's Encrypt certificates automatically for
  `APP_DOMAIN`. Ports 80 and 443 must be open.
- Plain Node: reverse proxy examples for Caddy and nginx + certbot.
- Platforms: TLS is managed by the platform once the domain is verified.
- The app refuses to set `Secure` cookies over HTTP outside development, and the System page
  warns when `APP_URL` is not HTTPS.

## Integrating with an existing website (MVP)

- **Links**: add a "Client galleries" menu item linking to `https://gallery.example.com`, and
  link individual public galleries from blog posts.
- **Return link**: every client-facing page shows the configured return-to-website link.
- **Brand continuity**: match logo, colors, and fonts in GalleryKit branding settings.
- **Not in MVP**: iframe/script embeds (Embeds module), headless API, subpath hosting
  (`example.com/gallery`, which needs a reverse proxy the existing site's host usually cannot
  provide).

## Email deliverability (if SMTP is used)

Send from an address on the photographer's domain and configure SPF/DKIM per their email
provider's instructions; the guide links to provider docs rather than duplicating them.
