# Operations: upgrades, backups, health

## Health

- `GET /api/health` → `200 {"status":"ok"}` when the database is reachable, `503` otherwise. Use it
  for uptime monitors and load balancers. It exposes no details.
- Admin → **System** (or the status dot in the header) checks the database and migrations, storage
  (write/read/delete), background jobs (heartbeat, waiting and failed counts), Stripe, email and
  HTTPS, each with a plain-language fix. **Run full check** also verifies the SMTP connection.

- `pnpm gk:doctor` (on the server) runs every check from the terminal, including bucket CORS, a
  live Stripe key check and the SMTP connection. It prints no secrets and exits with code 1 when
  something needs fixing — handy right after installing or changing `.env`.

## Upgrading

Releases follow semantic versioning; read [CHANGELOG.md](../CHANGELOG.md) first. Database
migrations are plain SQL files in `drizzle/`, applied in order, recorded in
`drizzle.__drizzle_migrations`, and never edited after release. Running them twice is safe, and
concurrent runs wait on an advisory lock.

1. **Back up** (below).
2. Get the new version (`git pull` of the release tag, or the new release archive).
3. Docker: `docker compose up -d --build` (the web container migrates on start).
   Node: `pnpm install --frozen-lockfile && pnpm db:migrate && pnpm build`, then restart web and worker.
   Vercel: `DATABASE_URL=<direct url> pnpm db:migrate`, then deploy.
4. Open **System** and check everything is green.

Breaking changes to the schema use two releases (add, migrate data, then remove), so you can
always roll back to the previous release's code after a migration.

## Backups

GalleryKit's data is in two places. Back up both.

**Database** (small: metadata, accounts, picks, orders):

```bash
# Docker Compose
docker compose exec db pg_dump -U gallerykit -Fc gallerykit > backups/gallerykit-$(date +%F).dump
# Any Postgres
pg_dump -Fc "$DATABASE_URL" > gallerykit-$(date +%F).dump
```

Schedule it daily (cron/systemd timer) and copy the files off the server. The dump contains hashed
passwords and tokens: store it encrypted.

**Photos** (large: the bucket). Copy the bucket to a second provider or region, e.g. with
[rclone](https://rclone.org): `rclone sync r2:gallerykit b2:gallerykit-backup --exclude "archives/**"`.
Many providers also offer bucket versioning or replication. Derivatives (`derivatives/`) can be
regenerated, but backing them up makes restores faster.

## Restore

1. Create an empty database and restore: `pg_restore --no-owner -d "$DATABASE_URL" gallerykit-YYYY-MM-DD.dump`.
2. Point `S3_*` at the bucket (or the restored copy).
3. Start GalleryKit with the **same** `SESSION_SECRET` (otherwise order receipt links change).
4. `pnpm db:migrate` if restoring into a newer version.

Test a restore at least once before you need it.

## Routine tasks

| Task                          | How                                                                                                                                                                                                      |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lost phone (two-step sign-in) | Sign in with a recovery code, or run the password reset below — it also turns two-step sign-in off                                                                                                       |
| Forgotten owner password      | `pnpm gk:reset-password owner@example.com` on the server (Docker: `docker compose exec web node --conditions=react-server --import tsx scripts/reset-password.ts owner@example.com`)                     |
| Remove an assistant           | Settings → People with access → Remove access (their sessions end immediately)                                                                                                                           |
| A client lost their link      | Gallery → Sharing → **New link** (old link stops working; picks are kept)                                                                                                                                |
| Photos stuck "Preparing"      | System page → Photo processing; start the worker, then **Retry** failed photos                                                                                                                           |
| Rotate `SESSION_SECRET`       | Change it and restart. Admins stay signed in (sessions are in the database); existing order receipt links stop working, and admins with two-step sign-in must use a recovery code (or the reset command) |
| Free storage                  | Deleted photos are removed permanently 30 days after deletion by the hourly cleanup job                                                                                                                  |
