# gallerykit.pics

The static sales site. No build step, no tracking, no external requests.

- `config.js`: paste the Stripe payment link URLs here (`site`, `agency`, and `agencyFounding` for
  the $299 founding price). Set `founding: false` once five founding licenses are sold; the page
  then shows $499. Until a link is set, Buy buttons jump to the price section or open an email.
- Photographs `img/photo-*.webp` are from Unsplash (Unsplash License): cover by Seljan Salim,
  client opener by Fotógrafo Samuel Cruz, back cover by Foto Pettine. Each has a `.json` provenance
  sidecar with the source URL; credits appear on the page and in the colophon. Keep credits when
  replacing them.
- Product screenshots `img/admin-*.webp` and `img/client-*.webp` come from the demo seeded with
  Jennifer Kalenberg's Unsplash photos (docs/DEMO.md § Real photographs), not the generated ones.
- `license.html` is generated from `LICENSE.md`: run `node scripts/build-site.mjs` after changing
  the license.
- To recapture the screenshots: seed with `DEMO_PHOTOS_DIR`, add a $12 photo and a $49 gallery
  price under Orders, start the app, then `node scripts/capture-screenshots.mjs`.
- Preview locally: `python3 -m http.server 4321 --directory site`.

Deploy: Cloudflare Pages, with `site` as the build output directory and no build command.
