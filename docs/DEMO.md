# Demo mode

A safe, read-only demonstration with generated sample images (no third-party photo rights).

```bash
# Fresh database + local storage (no S3 needed)
pnpm db:dev --memory &                 # or any empty PostgreSQL
pnpm db:migrate
pnpm db:seed-demo                      # creates the studio, 2 galleries, a client with picks
DEMO_MODE=true STORAGE_DRIVER=local pnpm dev   # or build + start for a hosted demo
```

The seed prints the admin sign-in (also shown on the login page in demo mode), a client link, a
guest link and a public gallery.

In demo mode:

- The admin is read-only: creating, editing, uploading, sharing and settings changes are refused
  with "This is a read-only demo".
- Clients can still heart photos and send picks, so the whole client experience can be tried.
- `STORAGE_DRIVER=local` is allowed in production builds so a hosted demo needs no bucket.

Reset a demo by re-creating the database and re-running the seed.

## Real photographs (for screenshots)

Set `DEMO_PHOTOS_DIR` to a folder with `wedding/` (18 JPEGs) and `lake/` (9 JPEGs) before seeding;
the files are used in name order and the second gallery is titled "Lake Country, Evening". Only use
photos you have the right to show. The sales-site screenshots use Jennifer Kalenberg's photos from
Unsplash (Unsplash License), kept out of the repository in `.data/demo-photos/`.
