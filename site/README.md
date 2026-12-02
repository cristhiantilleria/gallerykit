# gallerykit.pics

The static sales site. No build step, no tracking, no external requests.

- `config.js`: paste the Stripe payment link URLs here. Until they're set, the Buy buttons open
  an email to support.
- `license.html` is generated from `LICENSE.md`: run `node scripts/build-site.mjs` after changing
  the license.
- `img/` screenshots come from the demo data: `pnpm db:seed-demo`, start the app, then
  `node scripts/capture-screenshots.mjs`.
- Preview locally: `python3 -m http.server 4321 --directory site`.

Deploy: Cloudflare Pages, with `site` as the build output directory and no build command.
