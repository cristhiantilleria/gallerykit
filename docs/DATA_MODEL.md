# Proposed Database Model

PostgreSQL 16+. All IDs `uuid` (UUIDv7, app-generated) unless noted. All tables have
`created_at timestamptz not null default now()`; mutable tables also `updated_at`. Soft delete
(`deleted_at`) only where recovery matters (galleries, photos). Money in integer minor units.

Token columns store `sha256(token)` as `bytea`, never the token. Password/PIN columns store
argon2id encoded strings.

## Installation and modules

**settings** — single row (`id smallint primary key check (id = 1)`)

- `studio_name`, `contact_email`
- `website_url`, `website_link_label` — return-to-website link
- `logo_light_asset_id`, `logo_dark_asset_id`, `favicon_asset_id` → `brand_assets`
- `default_theme`, `brand_tokens jsonb` (validated overrides: accent, surfaces, font pairing)
- `show_credit boolean default false` — optional "Made with GalleryKit"
- `modules jsonb` — `{ "commerce": false, "portfolio": false, "embeds": false, "api": false }`
- `currency char(3)`, `default_download_policy`
- `setup_completed_at`, `demo_mode boolean`

**brand_assets** — `id`, `kind` (logo/favicon/og_image), `storage_key`, `mime_type`, `bytes`,
`width`, `height`. Small, processed like photos but public by design.

## Admin identity

**admin_users** — `id`, `email citext unique`, `name`, `password_hash`, `role`
(`owner`|`admin`), `disabled_at`, `last_login_at`.
Partial unique index: `unique (role) where role = 'owner'` — exactly one owner; setup closes when
it exists.

**admin_invites** — `id`, `email`, `role`, `token_hash unique`, `invited_by`, `expires_at`,
`accepted_at`, `revoked_at`.

**admin_sessions** — `id`, `token_hash unique`, `user_id`, `expires_at` (absolute),
`idle_expires_at`, `last_seen_at`, `ip` (truncated), `user_agent`, `revoked_at`.

## Galleries and photos

**galleries** — `id`, `slug unique`, `title`, `subtitle`, `description`, `event_date`,
`status` (`draft`|`published`|`archived`), `visibility` (`public`|`unlisted`|`private`),
`theme`, `theme_options jsonb`, `cover_photo_id`, `download_policy` (`none`|`web`|`original`),
`expires_at`, `content_version int` (bumped on any change affecting archives), `photo_count`
(denormalized, maintained by service), `deleted_at`.

**gallery_sections** — `id`, `gallery_id`, `title`, `position`.

**photos** — `id`, `gallery_id`, `section_id null`, `position` (fractional-index `text`, cheap
reorders of thousands of rows), `status` (`pending`|`processing`|`ready`|`failed`|`rejected`),
`hidden boolean`, `restricted boolean`, `original_key`, `original_filename`, `original_bytes`,
`detected_format`, `width`, `height` (post-orientation), `taken_at`, `exif_public jsonb`
(allow-listed: camera, lens, focal length, aperture, shutter, ISO — no GPS, no serials),
`placeholder text` (tiny blurred data URI), `alt_text`, `caption`, `processing_error`,
`deleted_at`.
Indexes: `(gallery_id, position)`, `(gallery_id, status)`.

**photo_variants** — `id`, `photo_id`, `kind` (`thumb`|`w640`|`w1024`|`w1600`|`w2400`|`social`),
`format` (`webp`|`jpeg`), `width`, `height`, `bytes`, `storage_key`.
`unique (photo_id, kind, format)` — makes regeneration idempotent.

**photo_restrictions** — `photo_id`, `proofing_session_id`, primary key on both. Only consulted
when `photos.restricted`.

## Uploads

**upload_batches** — `id`, `gallery_id`, `section_id null`, `created_by`, `file_count`,
`status` (`open`|`completed`|`abandoned`).

**uploads** — `id`, `batch_id`, `gallery_id`, `created_by`, `storage_key` (server-generated),
`s3_upload_id` (multipart id), `client_filename`, `declared_bytes`, `declared_type`,
`fingerprint` (name + size + lastModified hash, used for resume matching), `status`
(`initiated`|`uploading`|`completed`|`verified`|`rejected`|`aborted`|`expired`), `photo_id null`,
`expires_at`, `error`.
`unique (batch_id, fingerprint)` — re-adding the same file to a batch resumes, not duplicates.

## Jobs

**jobs** — `id bigint generated always as identity`, `type`, `payload jsonb`,
`idempotency_key text unique null`, `status` (`queued`|`running`|`succeeded`|`failed`|`dead`),
`priority smallint`, `attempts`, `max_attempts`, `run_after`, `lease_expires_at`, `locked_by`,
`last_error`, `finished_at`.
Index: `(status, priority, run_after)` partial `where status = 'queued'`.
Claimed with `FOR UPDATE SKIP LOCKED`; expired leases return to `queued`.

**job_runner_heartbeats** — `runner_id`, `mode`, `last_seen_at`, `version` (shown on System page).

## Visitor access

**share_links** — `id`, `gallery_id`, `label`, `token_hash unique`, `password_hash null`,
`allow_downloads` (`none`|`web`), `expires_at`, `revoked_at`, `rotated_from_id null`,
`last_used_at`, `use_count`.
Rotation = create new row with `rotated_from_id`, revoke old row (and its visitor sessions).

**proofing_sessions** — `id`, `gallery_id`, `client_name`, `client_email`, `token_hash unique`,
`pin_hash null`, `can_favorite`, `can_comment`, `download_policy` (`none`|`web`|`original`),
`selection_limit int null`, `status` (`invited`|`active`|`submitted`|`closed`), `submitted_at`,
`expires_at`, `revoked_at`.

**visitor_sessions** — `id`, `token_hash unique`, `gallery_id`, `share_link_id null`,
`proofing_session_id null` (exactly one set — check constraint), `expires_at`, `revoked_at`,
`last_seen_at`. Revoking a link or session revokes its visitor sessions in the same transaction.

**selections** — `proofing_session_id`, `photo_id`, primary key on both.

**comments** — `id`, `proofing_session_id`, `photo_id`, `author` (`client`|`admin`),
`admin_user_id null`, `body`, `deleted_at`.

## Downloads

**download_archives** — `id`, `gallery_id`, `scope` (`gallery`|`section`|`selection`|`order`),
`scope_ref uuid null`, `quality` (`web`|`original`), `content_version`, `status`
(`queued`|`building`|`ready`|`failed`|`stale`), `total_bytes`, `expires_at`.
`unique (gallery_id, scope, scope_ref, quality, content_version)` — one archive per state.

**download_archive_parts** — `archive_id`, `part_number`, `storage_key`, `bytes`, `photo_count`,
`status`. Each part is built by its own job.

**download_grants** — `id`, `token_hash unique`, `order_id null`, `proofing_session_id null`,
`scope`, `scope_ref`, `quality`, `expires_at`, `max_uses null`, `use_count`.

## Commerce (module)

**products** — `id`, `name`, `kind` (`photo_download`|`gallery_download`), `quality`
(`web`|`original`), `price_minor int`, `currency`, `gallery_id null` (null = all galleries),
`active`.

**orders** — `id`, `number` (human-readable, unique), `gallery_id`, `proofing_session_id null`,
`customer_email`, `status` (`pending`|`paid`|`fulfilled`|`refunded`|`canceled`|`expired`),
`subtotal_minor`, `total_minor`, `currency`, `stripe_checkout_session_id unique`,
`stripe_payment_intent_id`, `paid_at`, `fulfilled_at`.

**order_items** — `id`, `order_id`, `product_id`, `photo_id null`, `unit_price_minor`,
`quantity`, `product_snapshot jsonb` (name/kind/quality at purchase time).

**stripe_events** — `event_id text primary key`, `type`, `received_at`, `processed_at`.
Insert-first idempotency: duplicate deliveries hit the primary key and no-op.

## Platform

**rate_limits** — `key text`, `window_start timestamptz`, `count int`, primary key on both.
Upsert-increment; a cleanup job deletes old windows.

**audit_log** — `id bigint identity`, `actor_kind`, `actor_id`, `action`, `target_kind`,
`target_id`, `ip` (truncated), `metadata jsonb`, `created_at`. Append-only by convention.

## Relationships at a glance

```
settings ─ brand_assets
admin_users ─< admin_sessions, admin_invites
galleries ─< gallery_sections ─< photos ─< photo_variants
galleries ─< share_links ─< visitor_sessions >─ proofing_sessions >─ galleries
proofing_sessions ─< selections >─ photos ; ─< comments >─ photos ; ─< photo_restrictions >─ photos
upload_batches ─< uploads ─ photos
galleries ─< download_archives ─< download_archive_parts
orders ─< order_items >─ products ; orders ─< download_grants
```
