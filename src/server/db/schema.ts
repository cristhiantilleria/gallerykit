import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  customType,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

/* Shared column helpers ------------------------------------------------------------------- */

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return "bytea";
  },
  fromDriver(value) {
    // PGlite returns Uint8Array; postgres.js returns Buffer.
    return Buffer.from(value as Uint8Array);
  },
});

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const createdAt = () => ts("created_at").notNull().defaultNow();
const updatedAt = () => ts("updated_at").notNull().defaultNow();

export type ModuleFlags = {
  commerce: boolean;
  portfolio: boolean;
  embeds: boolean;
  api: boolean;
};

export type WatermarkStyle = {
  /** Text to stamp; null uses the studio name. Ignored when useLogo is true and a logo exists. */
  text: string | null;
  useLogo: boolean;
  position: "tiled" | "center" | "corner";
  /** 0.1–0.8 */
  opacity: number;
};

export const DEFAULT_WATERMARK: WatermarkStyle = {
  text: null,
  useLogo: false,
  position: "tiled",
  opacity: 0.35,
};

export type BrandTokens = {
  accent?: string;
  fontPairing?: string;
};

export type ExifPublic = {
  make?: string;
  model?: string;
  lens?: string;
  focalLength?: number;
  fNumber?: number;
  exposureTime?: number;
  iso?: number;
};

export const DOWNLOAD_POLICIES = ["none", "web", "original"] as const;
export type DownloadPolicy = (typeof DOWNLOAD_POLICIES)[number];

/* Installation ---------------------------------------------------------------------------- */

export const settings = pgTable(
  "settings",
  {
    id: smallint("id").primaryKey().default(1),
    studioName: text("studio_name").notNull().default("My Studio"),
    contactEmail: text("contact_email"),
    websiteUrl: text("website_url"),
    websiteLinkLabel: text("website_link_label"),
    logoAssetId: uuid("logo_asset_id"),
    faviconAssetId: uuid("favicon_asset_id"),
    defaultTheme: text("default_theme").notNull().default("monograph"),
    brandTokens: jsonb("brand_tokens").$type<BrandTokens>().notNull().default({}),
    showCredit: boolean("show_credit").notNull().default(false),
    watermark: jsonb("watermark").$type<WatermarkStyle>().notNull().default(DEFAULT_WATERMARK),
    modules: jsonb("modules")
      .$type<ModuleFlags>()
      .notNull()
      .default({ commerce: false, portfolio: false, embeds: false, api: false }),
    currency: text("currency").notNull().default("usd"),
    defaultDownloadPolicy: text("default_download_policy", { enum: DOWNLOAD_POLICIES })
      .notNull()
      .default("web"),
    setupCompletedAt: ts("setup_completed_at"),
    updatedAt: updatedAt(),
  },
  (t) => [check("settings_singleton", sql`${t.id} = 1`)],
);

export const brandAssets = pgTable("brand_assets", {
  id: uuid("id").primaryKey(),
  kind: text("kind", { enum: ["logo", "favicon"] }).notNull(),
  storageKey: text("storage_key").notNull(),
  mimeType: text("mime_type").notNull(),
  bytes: integer("bytes").notNull(),
  width: integer("width"),
  height: integer("height"),
  createdAt: createdAt(),
});

/* Admin identity -------------------------------------------------------------------------- */

export const ADMIN_ROLES = ["owner", "admin"] as const;
export type AdminRole = (typeof ADMIN_ROLES)[number];

export const adminUsers = pgTable(
  "admin_users",
  {
    id: uuid("id").primaryKey(),
    email: text("email").notNull(),
    name: text("name").notNull(),
    passwordHash: text("password_hash").notNull(),
    role: text("role", { enum: ADMIN_ROLES }).notNull(),
    disabledAt: ts("disabled_at"),
    lastLoginAt: ts("last_login_at"),
    /** Two-step sign-in: TOTP seed sealed with a key derived from SESSION_SECRET. */
    totpSecretSealed: text("totp_secret_sealed"),
    /** Seed shown during set-up, before the first code confirms it. */
    totpPendingSealed: text("totp_pending_sealed"),
    totpEnabledAt: ts("totp_enabled_at"),
    /** Last accepted time-step, so a code can't be used twice. */
    totpLastCounter: bigint("totp_last_counter", { mode: "number" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("admin_users_email_lower").on(sql`lower(${t.email})`),
    // Exactly one owner can exist; first-run setup closes once it does (ADR-0007).
    uniqueIndex("admin_users_single_owner")
      .on(t.role)
      .where(sql`${t.role} = 'owner'`),
  ],
);

export const adminInvites = pgTable("admin_invites", {
  id: uuid("id").primaryKey(),
  email: text("email").notNull(),
  role: text("role", { enum: ADMIN_ROLES }).notNull(),
  tokenHash: bytea("token_hash").notNull().unique(),
  invitedBy: uuid("invited_by")
    .notNull()
    .references(() => adminUsers.id),
  expiresAt: ts("expires_at").notNull(),
  acceptedAt: ts("accepted_at"),
  revokedAt: ts("revoked_at"),
  createdAt: createdAt(),
});

export const adminRecoveryCodes = pgTable(
  "admin_recovery_codes",
  {
    id: uuid("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => adminUsers.id, { onDelete: "cascade" }),
    codeHash: bytea("code_hash").notNull().unique(),
    usedAt: ts("used_at"),
    createdAt: createdAt(),
  },
  (t) => [index("admin_recovery_codes_user").on(t.userId)],
);

/** A password was correct; the second step is still pending. Short-lived. */
export const adminLoginChallenges = pgTable("admin_login_challenges", {
  id: uuid("id").primaryKey(),
  tokenHash: bytea("token_hash").notNull().unique(),
  userId: uuid("user_id")
    .notNull()
    .references(() => adminUsers.id, { onDelete: "cascade" }),
  attempts: integer("attempts").notNull().default(0),
  expiresAt: ts("expires_at").notNull(),
  usedAt: ts("used_at"),
  createdAt: createdAt(),
});

export const adminSessions = pgTable(
  "admin_sessions",
  {
    id: uuid("id").primaryKey(),
    tokenHash: bytea("token_hash").notNull().unique(),
    userId: uuid("user_id")
      .notNull()
      .references(() => adminUsers.id, { onDelete: "cascade" }),
    expiresAt: ts("expires_at").notNull(),
    idleExpiresAt: ts("idle_expires_at").notNull(),
    lastSeenAt: ts("last_seen_at").notNull().defaultNow(),
    ip: text("ip"),
    userAgent: text("user_agent"),
    revokedAt: ts("revoked_at"),
    createdAt: createdAt(),
  },
  (t) => [index("admin_sessions_user").on(t.userId)],
);

/* Galleries and photos -------------------------------------------------------------------- */

export const GALLERY_STATUSES = ["draft", "published", "archived"] as const;
export const GALLERY_VISIBILITIES = ["public", "unlisted", "private"] as const;
export type GalleryVisibility = (typeof GALLERY_VISIBILITIES)[number];

export const galleries = pgTable(
  "galleries",
  {
    id: uuid("id").primaryKey(),
    slug: text("slug").notNull().unique(),
    title: text("title").notNull(),
    subtitle: text("subtitle"),
    description: text("description"),
    eventDate: text("event_date"),
    status: text("status", { enum: GALLERY_STATUSES }).notNull().default("draft"),
    visibility: text("visibility", { enum: GALLERY_VISIBILITIES }).notNull().default("unlisted"),
    theme: text("theme").notNull().default("monograph"),
    themeOptions: jsonb("theme_options").$type<Record<string, string>>().notNull().default({}),
    coverPhotoId: uuid("cover_photo_id"),
    downloadPolicy: text("download_policy", { enum: DOWNLOAD_POLICIES }).notNull().default("web"),
    /** Burn the studio watermark into the previews clients see (downloads stay clean). */
    watermark: boolean("watermark").notNull().default(false),
    expiresAt: ts("expires_at"),
    contentVersion: integer("content_version").notNull().default(1),
    deletedAt: ts("deleted_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("galleries_status").on(t.status)],
);

export const gallerySections = pgTable(
  "gallery_sections",
  {
    id: uuid("id").primaryKey(),
    galleryId: uuid("gallery_id")
      .notNull()
      .references(() => galleries.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    position: text("position").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("gallery_sections_gallery").on(t.galleryId, t.position)],
);

export const PHOTO_STATUSES = ["pending", "processing", "ready", "failed", "rejected"] as const;
export type PhotoStatus = (typeof PHOTO_STATUSES)[number];

export const photos = pgTable(
  "photos",
  {
    id: uuid("id").primaryKey(),
    galleryId: uuid("gallery_id")
      .notNull()
      .references(() => galleries.id, { onDelete: "cascade" }),
    sectionId: uuid("section_id").references(() => gallerySections.id, { onDelete: "set null" }),
    position: text("position").notNull(),
    status: text("status", { enum: PHOTO_STATUSES }).notNull().default("pending"),
    hidden: boolean("hidden").notNull().default(false),
    restricted: boolean("restricted").notNull().default(false),
    originalKey: text("original_key").notNull(),
    originalFilename: text("original_filename").notNull(),
    originalBytes: bigint("original_bytes", { mode: "number" }).notNull(),
    detectedFormat: text("detected_format"),
    width: integer("width"),
    height: integer("height"),
    takenAt: ts("taken_at"),
    exifPublic: jsonb("exif_public").$type<ExifPublic>(),
    placeholder: text("placeholder"),
    altText: text("alt_text"),
    caption: text("caption"),
    processingError: text("processing_error"),
    deletedAt: ts("deleted_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("photos_gallery_position").on(t.galleryId, t.position),
    index("photos_gallery_status").on(t.galleryId, t.status),
  ],
);

export const VARIANT_KINDS = [
  "thumb",
  "w1024",
  "w1600",
  "w2400",
  "social",
  "download",
  "wm_thumb",
  "wm_w1024",
  "wm_w1600",
  "wm_w2400",
] as const;
export type VariantKind = (typeof VARIANT_KINDS)[number];

export const photoVariants = pgTable(
  "photo_variants",
  {
    id: uuid("id").primaryKey(),
    photoId: uuid("photo_id")
      .notNull()
      .references(() => photos.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: VARIANT_KINDS }).notNull(),
    format: text("format", { enum: ["webp", "jpeg"] }).notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    bytes: integer("bytes").notNull(),
    storageKey: text("storage_key").notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("photo_variants_unique").on(t.photoId, t.kind, t.format)],
);

/* Uploads --------------------------------------------------------------------------------- */

export const uploadBatches = pgTable("upload_batches", {
  id: uuid("id").primaryKey(),
  galleryId: uuid("gallery_id")
    .notNull()
    .references(() => galleries.id, { onDelete: "cascade" }),
  createdBy: uuid("created_by")
    .notNull()
    .references(() => adminUsers.id),
  fileCount: integer("file_count").notNull(),
  status: text("status", { enum: ["open", "completed", "abandoned"] })
    .notNull()
    .default("open"),
  createdAt: createdAt(),
});

export const UPLOAD_STATUSES = [
  "initiated",
  "completed",
  "rejected",
  "aborted",
  "expired",
] as const;

export const uploads = pgTable(
  "uploads",
  {
    id: uuid("id").primaryKey(),
    batchId: uuid("batch_id")
      .notNull()
      .references(() => uploadBatches.id, { onDelete: "cascade" }),
    galleryId: uuid("gallery_id")
      .notNull()
      .references(() => galleries.id, { onDelete: "cascade" }),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => adminUsers.id),
    storageKey: text("storage_key").notNull().unique(),
    multipartUploadId: text("multipart_upload_id").notNull(),
    clientFilename: text("client_filename").notNull(),
    declaredBytes: bigint("declared_bytes", { mode: "number" }).notNull(),
    declaredType: text("declared_type"),
    fingerprint: text("fingerprint").notNull(),
    partSize: integer("part_size").notNull(),
    status: text("status", { enum: UPLOAD_STATUSES }).notNull().default("initiated"),
    photoId: uuid("photo_id"),
    expiresAt: ts("expires_at").notNull(),
    error: text("error"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("uploads_batch_fingerprint").on(t.batchId, t.fingerprint),
    index("uploads_status_expires").on(t.status, t.expiresAt),
  ],
);

/* Jobs ------------------------------------------------------------------------------------ */

export const JOB_STATUSES = ["queued", "running", "succeeded", "failed", "dead"] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

export const jobs = pgTable(
  "jobs",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    type: text("type").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    idempotencyKey: text("idempotency_key").unique(),
    status: text("status", { enum: JOB_STATUSES }).notNull().default("queued"),
    priority: smallint("priority").notNull().default(5),
    attempts: integer("attempts").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(5),
    runAfter: ts("run_after").notNull().defaultNow(),
    leaseExpiresAt: ts("lease_expires_at"),
    lockedBy: text("locked_by"),
    lastError: text("last_error"),
    finishedAt: ts("finished_at"),
    createdAt: createdAt(),
  },
  (t) => [
    index("jobs_claim")
      .on(t.priority, t.runAfter)
      .where(sql`${t.status} = 'queued'`),
    index("jobs_status").on(t.status),
  ],
);

export const jobRunnerHeartbeats = pgTable("job_runner_heartbeats", {
  runnerId: text("runner_id").primaryKey(),
  mode: text("mode", { enum: ["worker", "tick"] }).notNull(),
  version: text("version").notNull(),
  lastSeenAt: ts("last_seen_at").notNull().defaultNow(),
});

/* Visitor access -------------------------------------------------------------------------- */

export const shareLinks = pgTable(
  "share_links",
  {
    id: uuid("id").primaryKey(),
    galleryId: uuid("gallery_id")
      .notNull()
      .references(() => galleries.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    tokenHash: bytea("token_hash").notNull().unique(),
    passwordHash: text("password_hash"),
    allowDownloads: text("allow_downloads", { enum: ["none", "web"] })
      .notNull()
      .default("none"),
    expiresAt: ts("expires_at"),
    revokedAt: ts("revoked_at"),
    rotatedFromId: uuid("rotated_from_id"),
    lastUsedAt: ts("last_used_at"),
    useCount: integer("use_count").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [index("share_links_gallery").on(t.galleryId)],
);

export const PROOFING_STATUSES = ["invited", "active", "submitted", "closed"] as const;

export const proofingSessions = pgTable(
  "proofing_sessions",
  {
    id: uuid("id").primaryKey(),
    galleryId: uuid("gallery_id")
      .notNull()
      .references(() => galleries.id, { onDelete: "cascade" }),
    clientName: text("client_name").notNull(),
    clientEmail: text("client_email"),
    tokenHash: bytea("token_hash").notNull().unique(),
    pinHash: text("pin_hash"),
    canFavorite: boolean("can_favorite").notNull().default(true),
    canComment: boolean("can_comment").notNull().default(true),
    downloadPolicy: text("download_policy", { enum: DOWNLOAD_POLICIES }).notNull().default("web"),
    selectionLimit: integer("selection_limit"),
    status: text("status", { enum: PROOFING_STATUSES }).notNull().default("invited"),
    submittedAt: ts("submitted_at"),
    expiresAt: ts("expires_at"),
    revokedAt: ts("revoked_at"),
    lastUsedAt: ts("last_used_at"),
    createdAt: createdAt(),
  },
  (t) => [index("proofing_sessions_gallery").on(t.galleryId)],
);

export const photoRestrictions = pgTable(
  "photo_restrictions",
  {
    photoId: uuid("photo_id")
      .notNull()
      .references(() => photos.id, { onDelete: "cascade" }),
    proofingSessionId: uuid("proofing_session_id")
      .notNull()
      .references(() => proofingSessions.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.photoId, t.proofingSessionId] })],
);

export const visitorSessions = pgTable(
  "visitor_sessions",
  {
    id: uuid("id").primaryKey(),
    tokenHash: bytea("token_hash").notNull().unique(),
    galleryId: uuid("gallery_id")
      .notNull()
      .references(() => galleries.id, { onDelete: "cascade" }),
    shareLinkId: uuid("share_link_id").references(() => shareLinks.id, { onDelete: "cascade" }),
    proofingSessionId: uuid("proofing_session_id").references(() => proofingSessions.id, {
      onDelete: "cascade",
    }),
    unlocked: boolean("unlocked").notNull(),
    expiresAt: ts("expires_at").notNull(),
    revokedAt: ts("revoked_at"),
    lastSeenAt: ts("last_seen_at").notNull().defaultNow(),
    createdAt: createdAt(),
  },
  (t) => [
    check(
      "visitor_sessions_one_grant",
      sql`(${t.shareLinkId} is null) <> (${t.proofingSessionId} is null)`,
    ),
  ],
);

export const selections = pgTable(
  "selections",
  {
    proofingSessionId: uuid("proofing_session_id")
      .notNull()
      .references(() => proofingSessions.id, { onDelete: "cascade" }),
    photoId: uuid("photo_id")
      .notNull()
      .references(() => photos.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.proofingSessionId, t.photoId] })],
);

export const comments = pgTable(
  "comments",
  {
    id: uuid("id").primaryKey(),
    proofingSessionId: uuid("proofing_session_id")
      .notNull()
      .references(() => proofingSessions.id, { onDelete: "cascade" }),
    photoId: uuid("photo_id")
      .notNull()
      .references(() => photos.id, { onDelete: "cascade" }),
    author: text("author", { enum: ["client", "admin"] }).notNull(),
    adminUserId: uuid("admin_user_id").references(() => adminUsers.id),
    body: text("body").notNull(),
    deletedAt: ts("deleted_at"),
    createdAt: createdAt(),
  },
  (t) => [index("comments_session_photo").on(t.proofingSessionId, t.photoId)],
);

/* Downloads ------------------------------------------------------------------------------- */

export const ARCHIVE_SCOPES = ["gallery", "selection", "order"] as const;
export type ArchiveScope = (typeof ARCHIVE_SCOPES)[number];

export const downloadArchives = pgTable(
  "download_archives",
  {
    id: uuid("id").primaryKey(),
    galleryId: uuid("gallery_id")
      .notNull()
      .references(() => galleries.id, { onDelete: "cascade" }),
    scope: text("scope", { enum: ARCHIVE_SCOPES }).notNull(),
    scopeRef: text("scope_ref").notNull().default(""),
    quality: text("quality", { enum: ["web", "original"] }).notNull(),
    contentVersion: integer("content_version").notNull(),
    status: text("status", { enum: ["building", "ready", "failed", "stale"] })
      .notNull()
      .default("building"),
    totalBytes: bigint("total_bytes", { mode: "number" }).notNull().default(0),
    expiresAt: ts("expires_at").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("download_archives_unique").on(
      t.galleryId,
      t.scope,
      t.scopeRef,
      t.quality,
      t.contentVersion,
    ),
  ],
);

export const downloadArchiveParts = pgTable(
  "download_archive_parts",
  {
    archiveId: uuid("archive_id")
      .notNull()
      .references(() => downloadArchives.id, { onDelete: "cascade" }),
    partNumber: integer("part_number").notNull(),
    photoIds: jsonb("photo_ids").$type<string[]>().notNull(),
    storageKey: text("storage_key").notNull(),
    bytes: bigint("bytes", { mode: "number" }).notNull().default(0),
    status: text("status", { enum: ["queued", "ready", "failed"] })
      .notNull()
      .default("queued"),
  },
  (t) => [primaryKey({ columns: [t.archiveId, t.partNumber] })],
);

export const downloadGrants = pgTable("download_grants", {
  id: uuid("id").primaryKey(),
  tokenHash: bytea("token_hash").notNull().unique(),
  orderId: uuid("order_id").references(() => orders.id, { onDelete: "cascade" }),
  galleryId: uuid("gallery_id")
    .notNull()
    .references(() => galleries.id, { onDelete: "cascade" }),
  photoIds: jsonb("photo_ids").$type<string[] | null>(),
  quality: text("quality", { enum: ["web", "original"] }).notNull(),
  expiresAt: ts("expires_at"),
  revokedAt: ts("revoked_at"),
  useCount: integer("use_count").notNull().default(0),
  createdAt: createdAt(),
});

/* Commerce -------------------------------------------------------------------------------- */

export const PRODUCT_KINDS = ["photo_download", "gallery_download"] as const;

export const products = pgTable("products", {
  id: uuid("id").primaryKey(),
  name: text("name").notNull(),
  kind: text("kind", { enum: PRODUCT_KINDS }).notNull(),
  quality: text("quality", { enum: ["web", "original"] }).notNull(),
  priceMinor: integer("price_minor").notNull(),
  currency: text("currency").notNull(),
  galleryId: uuid("gallery_id").references(() => galleries.id, { onDelete: "cascade" }),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
});

export const ORDER_STATUSES = [
  "pending",
  "paid",
  "fulfilled",
  "refunded",
  "canceled",
  "expired",
] as const;

export const orders = pgTable("orders", {
  id: uuid("id").primaryKey(),
  number: text("number").notNull().unique(),
  galleryId: uuid("gallery_id")
    .notNull()
    .references(() => galleries.id),
  proofingSessionId: uuid("proofing_session_id").references(() => proofingSessions.id, {
    onDelete: "set null",
  }),
  customerEmail: text("customer_email"),
  status: text("status", { enum: ORDER_STATUSES }).notNull().default("pending"),
  totalMinor: integer("total_minor").notNull(),
  currency: text("currency").notNull(),
  stripeCheckoutSessionId: text("stripe_checkout_session_id").unique(),
  stripePaymentIntentId: text("stripe_payment_intent_id"),
  accessTokenHash: bytea("access_token_hash").notNull().unique(),
  paidAt: ts("paid_at"),
  fulfilledAt: ts("fulfilled_at"),
  createdAt: createdAt(),
});

export const orderItems = pgTable("order_items", {
  id: uuid("id").primaryKey(),
  orderId: uuid("order_id")
    .notNull()
    .references(() => orders.id, { onDelete: "cascade" }),
  productId: uuid("product_id")
    .notNull()
    .references(() => products.id),
  photoId: uuid("photo_id").references(() => photos.id, { onDelete: "set null" }),
  unitPriceMinor: integer("unit_price_minor").notNull(),
  quantity: integer("quantity").notNull().default(1),
  productSnapshot: jsonb("product_snapshot")
    .$type<{ name: string; kind: string; quality: string }>()
    .notNull(),
});

export const stripeEvents = pgTable("stripe_events", {
  eventId: text("event_id").primaryKey(),
  type: text("type").notNull(),
  receivedAt: ts("received_at").notNull().defaultNow(),
  processedAt: ts("processed_at"),
});

/* Platform -------------------------------------------------------------------------------- */

export const rateLimits = pgTable(
  "rate_limits",
  {
    key: text("key").notNull(),
    windowStart: ts("window_start").notNull(),
    count: integer("count").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.key, t.windowStart] })],
);

export const auditLog = pgTable(
  "audit_log",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    actorKind: text("actor_kind").notNull(),
    actorId: text("actor_id"),
    action: text("action").notNull(),
    targetKind: text("target_kind"),
    targetId: text("target_id"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: createdAt(),
  },
  (t) => [index("audit_log_created").on(t.createdAt)],
);
