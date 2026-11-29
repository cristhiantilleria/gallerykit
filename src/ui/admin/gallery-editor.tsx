"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
  type DragEvent,
  type KeyboardEvent,
} from "react";
import {
  deleteGalleryAction,
  editorThumbsAction,
  movePhotoAction,
  photosAction,
  restrictPhotosAction,
  sectionAction,
  setGalleryStatusAction,
  updateGalleryAction,
  updatePhotoAction,
} from "@/app/admin/(app)/actions";
import { THEMES, THEME_IDS } from "@/shared/themes";
import { ActionForm, Field, FormMessage, SubmitButton } from "@/ui/forms";
import { ConfirmDialog, TextDialog } from "./dialog";
import { ShareDialog, SharingList, type SharingData } from "./share-dialog";
import { UploadPanel, useUploader } from "./uploader";

export type EditorPhoto = {
  id: string;
  sectionId: string | null;
  status: "pending" | "processing" | "ready" | "failed" | "rejected";
  hidden: boolean;
  restricted: boolean;
  restrictedTo: string[];
  filename: string;
  altText: string | null;
  caption: string | null;
  error: string | null;
  width: number | null;
  height: number | null;
  /** Signed thumbnail; null until requested (large galleries) or while processing. */
  thumb: string | null;
};

export type EditorGallery = {
  id: string;
  slug: string;
  title: string;
  subtitle: string | null;
  description: string | null;
  eventDate: string | null;
  status: "draft" | "published" | "archived";
  visibility: "public" | "unlisted" | "private";
  theme: string;
  themeOptions: Record<string, string>;
  downloadPolicy: string;
  watermark: boolean;
  expiresAt: string | null;
  coverPhotoId: string | null;
};

type Props = {
  gallery: EditorGallery;
  sections: { id: string; title: string }[];
  photos: EditorPhoto[];
  sharing: SharingData;
  appUrl: string;
  emailEnabled: boolean;
  demo: boolean;
  /** Ready photos still waiting for watermarked previews (galleries with watermarks on). */
  watermarkPending: number;
};

const GRID_PAGE = 240;
const ACCEPT =
  ".jpg,.jpeg,.png,.tif,.tiff,.webp,.heic,.heif,image/jpeg,image/png,image/tiff,image/webp,image/heic,image/heif";

function shareSummary(g: EditorGallery, s: SharingData) {
  if (g.status === "archived") return "Archived";
  if (g.visibility === "public" && g.status === "published") return "Public";
  const parts = [];
  if (s.clients.length)
    parts.push(
      s.clients.length === 1
        ? `Shared with ${s.clients[0]!.clientName}`
        : `Shared with ${s.clients.length} clients`,
    );
  if (s.links.length) parts.push(`${s.links.length} link${s.links.length === 1 ? "" : "s"}`);
  return parts.length ? parts.join(" · ") : "Not shared yet";
}

export function GalleryEditor({
  gallery,
  sections,
  photos,
  sharing,
  appUrl,
  emailEnabled,
  demo,
  watermarkPending,
}: Props) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [anchor, setAnchor] = useState<string | null>(null);
  const [section, setSection] = useState<string | "all">("all");
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropBefore, setDropBefore] = useState<string | null>(null);
  const [fileDrag, setFileDrag] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  const refresh = useCallback(() => router.refresh(), [router]);
  const uploader = useUploader({
    galleryId: gallery.id,
    onFileDone: useThrottled(refresh, 2500),
    onBatchDone: refresh,
  });

  // Keep the grid live while photos are processing (DESIGN.md: always show what's happening).
  const processing = photos.filter(
    (p) => p.status === "pending" || p.status === "processing",
  ).length;
  useEffect(() => {
    if (!processing && !watermarkPending) return;
    const id = setInterval(refresh, 3000);
    return () => clearInterval(id);
  }, [processing, watermarkPending, refresh]);

  const visible = useMemo(
    () => (section === "all" ? photos : photos.filter((p) => p.sectionId === section)),
    [photos, section],
  );
  // Large galleries: render the grid in pages and sign thumbnails just before they scroll in.
  const [rendered, setRendered] = useState(GRID_PAGE);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const requested = useRef(new Set<string>());
  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setRendered((n) => n + GRID_PAGE);
      },
      { rootMargin: "800px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [visible.length]);
  useEffect(() => {
    const missing = visible
      .slice(0, rendered + GRID_PAGE)
      .filter((p) => p.status === "ready" && !p.thumb && !requested.current.has(p.id))
      .map((p) => p.id);
    if (!missing.length) return;
    for (const id of missing) requested.current.add(id);
    void editorThumbsAction(gallery.id, missing.slice(0, 400)).then((r) => {
      if (r.ok) setThumbs((prev) => ({ ...prev, ...r.data }));
    });
  }, [visible, rendered, gallery.id]);
  const thumbOf = (p: EditorPhoto) => p.thumb ?? thumbs[p.id] ?? null;

  const failed = photos.filter((p) => p.status === "failed" || p.status === "rejected");
  const selectedIds = [...selected].filter((id) => photos.some((p) => p.id === id));
  const single = selectedIds.length === 1 ? photos.find((p) => p.id === selectedIds[0]) : undefined;

  const run = (fn: () => Promise<{ ok: boolean; error?: string }>) =>
    start(async () => {
      setError(null);
      const r = await fn();
      if (!r.ok) setError(r.error ?? "Something went wrong.");
    });

  const toggle = (id: string, e: { shiftKey: boolean; metaKey: boolean; ctrlKey: boolean }) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (e.shiftKey && anchor) {
        const ids = visible.map((p) => p.id);
        const from = Math.min(ids.indexOf(anchor), ids.indexOf(id));
        const to = Math.max(ids.indexOf(anchor), ids.indexOf(id));
        for (const x of ids.slice(from, to + 1)) next.add(x);
      } else if (e.metaKey || e.ctrlKey || prev.size > 0) {
        if (next.has(id)) next.delete(id);
        else next.add(id);
      } else {
        next.clear();
        next.add(id);
      }
      return next;
    });
    setAnchor(id);
  };

  const move = (id: string, delta: number) => {
    const ids = photos.map((p) => p.id);
    const i = ids.indexOf(id);
    const j = i + delta;
    if (i < 0 || j < 0 || j >= ids.length) return;
    const after = delta > 0 ? ids[j]! : (ids[j - 1] ?? null);
    const before = delta > 0 ? (ids[j + 1] ?? null) : ids[j]!;
    run(() => movePhotoAction(gallery.id, id, after, before));
  };

  const onGridKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const target = (e.target as HTMLElement).closest<HTMLElement>("[data-photo]");
    if ((e.metaKey || e.ctrlKey) && e.key === "a") {
      e.preventDefault();
      setSelected(new Set(visible.map((p) => p.id)));
      return;
    }
    if (e.key === "Escape") return setSelected(new Set());
    if (!target) return;
    const id = target.dataset.photo!;
    const items = [...(gridRef.current?.querySelectorAll<HTMLElement>("[data-photo]") ?? [])];
    const idx = items.indexOf(target);
    const cols = Math.max(
      1,
      Math.round((gridRef.current?.clientWidth ?? 600) / (target.clientWidth + 6)),
    );
    const focusAt = (n: number) => items[Math.max(0, Math.min(items.length - 1, n))]?.focus();
    if (e.altKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      e.preventDefault();
      move(id, e.key === "ArrowRight" ? 1 : -1);
    } else if (e.key === "ArrowRight") focusAt(idx + 1);
    else if (e.key === "ArrowLeft") focusAt(idx - 1);
    else if (e.key === "ArrowDown") {
      e.preventDefault();
      focusAt(idx + cols);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      focusAt(idx - cols);
    } else if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      toggle(id, { shiftKey: e.shiftKey, metaKey: true, ctrlKey: false });
    }
  };

  const onDropPhoto = (targetId: string) => {
    if (!dragId || dragId === targetId) return;
    const ids = photos.map((p) => p.id).filter((x) => x !== dragId);
    const i = ids.indexOf(targetId);
    run(() => movePhotoAction(gallery.id, dragId, ids[i - 1] ?? null, targetId));
    setDragId(null);
    setDropBefore(null);
  };

  const onFiles = (list: FileList | null) => {
    if (list?.length) void uploader.add([...list]);
  };

  const pageDrag = (e: DragEvent) => {
    if (e.dataTransfer.types.includes("Files")) {
      e.preventDefault();
      setFileDrag(e.type !== "dragleave");
    }
  };

  const [confirmDelete, setConfirmDelete] = useState(false);
  const bulk = (op: "hide" | "show" | "delete" | "cover" | "retry") => {
    run(async () => {
      const r = await photosAction(gallery.id, op, selectedIds);
      if (r.ok && op === "delete") setSelected(new Set());
      return r;
    });
  };

  const publicUrl = `${appUrl}/g/${gallery.slug}`;

  return (
    <div
      onDragEnter={pageDrag}
      onDragOver={pageDrag}
      onDragLeave={pageDrag}
      onDrop={(e) => {
        if (e.dataTransfer.files.length) {
          e.preventDefault();
          setFileDrag(false);
          onFiles(e.dataTransfer.files);
        }
      }}
    >
      {fileDrag && (
        <div className="pg-drop-overlay">Drop photos to add them to “{gallery.title}”</div>
      )}
      <div className="adm-page-head">
        <div>
          <Link className="adm-crumb" href="/admin">
            Galleries /
          </Link>
          <h1>{gallery.title}</h1>
          <p className="adm-meta">
            {photos.length} photo{photos.length === 1 ? "" : "s"} · {shareSummary(gallery, sharing)}
          </p>
        </div>
        <div className="adm-actions">
          <button
            className="btn"
            type="button"
            onClick={() => fileInput.current?.click()}
            disabled={demo}
          >
            Add photos
          </button>
          <a className="btn" href={`/g/${gallery.slug}`} target="_blank" rel="noreferrer">
            Preview
          </a>
          <ShareDialog
            galleryId={gallery.id}
            visibility={gallery.visibility}
            emailEnabled={emailEnabled}
            publicUrl={publicUrl}
          />
        </div>
      </div>
      <input
        ref={fileInput}
        type="file"
        multiple
        accept={ACCEPT}
        hidden
        onChange={(e) => {
          onFiles(e.target.files);
          e.target.value = "";
        }}
      />

      {error && (
        <div className="banner" data-tone="error" role="alert">
          {error}
        </div>
      )}
      <UploadPanel u={uploader} />
      {watermarkPending > 0 && (
        <div className="banner" role="status">
          Adding your watermark to {watermarkPending} photo{watermarkPending === 1 ? "" : "s"}…
          Clients see them as soon as each is ready.
        </div>
      )}
      {processing > 0 && !uploader.summary.active && (
        <div className="banner" role="status">
          Preparing {processing} photo{processing === 1 ? "" : "s"}… They&apos;ll appear here as
          they&apos;re ready.
        </div>
      )}
      {failed.length > 0 && (
        <div className="banner" data-tone="warning" role="status">
          {failed.length} photo{failed.length === 1 ? "" : "s"} couldn&apos;t be processed.
          <button
            className="btn btn-sm"
            type="button"
            onClick={() => setSelected(new Set(failed.map((p) => p.id)))}
          >
            Review
          </button>
        </div>
      )}

      <div className="editor">
        <div>
          {(sections.length > 0 || photos.length > 0) && (
            <SectionBar
              galleryId={gallery.id}
              sections={sections}
              current={section}
              onChange={setSection}
              counts={photos}
              run={run}
            />
          )}
          {photos.length === 0 ? (
            <div className="pg-dropzone" data-active={fileDrag}>
              <p
                style={{
                  fontSize: "1.0625rem",
                  color: "var(--color-text)",
                  margin: "0 0 var(--space-2)",
                }}
              >
                Drop photos here
              </p>
              <p style={{ margin: "0 0 var(--space-4)" }}>
                JPEG, PNG, TIFF, WebP or iPhone HEIC. Thousands at once is fine.
              </p>
              <button
                className="btn btn-primary"
                type="button"
                onClick={() => fileInput.current?.click()}
                disabled={demo}
              >
                Choose photos
              </button>
            </div>
          ) : (
            <div
              ref={gridRef}
              className="pg"
              role="listbox"
              aria-multiselectable="true"
              aria-label="Photos. Use arrow keys to move, Space to select, Alt+arrow to reorder."
              onKeyDown={onGridKey}
            >
              {visible.slice(0, rendered).map((p, i) => (
                <div
                  key={p.id}
                  role="option"
                  tabIndex={i === 0 ? 0 : -1}
                  aria-selected={selected.has(p.id)}
                  aria-label={`${p.filename}${p.hidden ? ", hidden" : ""}${p.status !== "ready" ? `, ${p.status}` : ""}`}
                  className="pg-item"
                  data-photo={p.id}
                  data-hidden={p.hidden}
                  data-dragging={dragId === p.id}
                  data-drop={dropBefore === p.id ? "before" : undefined}
                  draggable={!demo}
                  onClick={(e) => toggle(p.id, e)}
                  onDragStart={(e) => {
                    setDragId(p.id);
                    e.dataTransfer.setData("text/plain", p.id);
                  }}
                  onDragOver={(e) => {
                    if (!dragId) return;
                    e.preventDefault();
                    setDropBefore(p.id);
                  }}
                  onDrop={(e) => {
                    if (!dragId) return;
                    e.preventDefault();
                    e.stopPropagation();
                    onDropPhoto(p.id);
                  }}
                  onDragEnd={() => {
                    setDragId(null);
                    setDropBefore(null);
                  }}
                >
                  {thumbOf(p) ? (
                    <img src={thumbOf(p)!} alt="" loading="lazy" draggable={false} />
                  ) : p.status === "ready" ? null : (
                    <span
                      className="pg-state"
                      data-tone={
                        p.status === "failed" || p.status === "rejected" ? "danger" : undefined
                      }
                    >
                      {p.status === "failed" || p.status === "rejected"
                        ? (p.error ?? "Couldn't process")
                        : "Preparing…"}
                    </span>
                  )}
                  <span className="pg-check" aria-hidden="true">
                    {selected.has(p.id) ? "✓" : ""}
                  </span>
                  <span className="pg-flags">
                    {gallery.coverPhotoId === p.id && <span className="badge">Cover</span>}
                    {p.hidden && <span className="badge">Hidden</span>}
                    {p.restricted && <span className="badge">Private</span>}
                  </span>
                </div>
              ))}
            </div>
          )}
          {photos.length > 0 && visible.length === 0 && (
            <p className="muted" style={{ padding: "var(--space-5) 0" }}>
              No photos in this section yet. Go to <strong>All</strong>, select photos, and choose
              “Move to section…”.
            </p>
          )}
          <div ref={sentinel} aria-hidden="true" style={{ height: 1 }} />
          <ConfirmDialog
            open={confirmDelete}
            title={`Delete ${selectedIds.length} photo${selectedIds.length === 1 ? "" : "s"}?`}
            body={
              <p style={{ margin: 0 }}>
                They disappear from the gallery and every client link now, and are permanently
                removed after 30 days.
              </p>
            }
            confirmLabel="Delete"
            onClose={() => setConfirmDelete(false)}
            onConfirm={() => {
              setConfirmDelete(false);
              bulk("delete");
            }}
          />

          {selectedIds.length > 0 && (
            <div className="bulkbar" role="toolbar" aria-label="Selected photos">
              <strong style={{ marginRight: "var(--space-2)" }}>
                {selectedIds.length} selected
              </strong>
              <button
                className="btn btn-sm"
                type="button"
                onClick={() =>
                  bulk(
                    selectedIds.every((id) => photos.find((p) => p.id === id)?.hidden)
                      ? "show"
                      : "hide",
                  )
                }
                disabled={pending}
              >
                {selectedIds.every((id) => photos.find((p) => p.id === id)?.hidden)
                  ? "Show"
                  : "Hide"}
              </button>
              {single?.status === "ready" && (
                <button
                  className="btn btn-sm"
                  type="button"
                  onClick={() => bulk("cover")}
                  disabled={pending}
                >
                  Use as cover
                </button>
              )}
              {sections.length > 0 && (
                <select
                  className="select btn-sm"
                  style={{
                    width: "auto",
                    minHeight: 30,
                    background: "transparent",
                    color: "inherit",
                  }}
                  aria-label="Move to section"
                  value=""
                  onChange={(e) =>
                    run(() =>
                      sectionAction(gallery.id, "assign", {
                        sectionId: e.target.value === "none" ? null : e.target.value,
                        photoIds: selectedIds,
                      }),
                    )
                  }
                >
                  <option value="" disabled>
                    Move to section…
                  </option>
                  <option value="none">No section</option>
                  {sections.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title}
                    </option>
                  ))}
                </select>
              )}
              {sharing.clients.length > 0 && (
                <select
                  className="select btn-sm"
                  style={{
                    width: "auto",
                    minHeight: 30,
                    background: "transparent",
                    color: "inherit",
                  }}
                  aria-label="Who can see these photos"
                  value=""
                  onChange={(e) =>
                    run(() =>
                      restrictPhotosAction(
                        gallery.id,
                        selectedIds,
                        e.target.value === "everyone" ? null : [e.target.value],
                      ),
                    )
                  }
                >
                  <option value="" disabled>
                    Who can see these…
                  </option>
                  <option value="everyone">Everyone who can see the gallery</option>
                  {sharing.clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      Only {c.clientName}
                    </option>
                  ))}
                </select>
              )}
              {selectedIds.some((id) =>
                ["failed", "rejected"].includes(photos.find((p) => p.id === id)?.status ?? ""),
              ) && (
                <button
                  className="btn btn-sm"
                  type="button"
                  onClick={() => bulk("retry")}
                  disabled={pending}
                >
                  Retry
                </button>
              )}
              <button
                className="btn btn-sm"
                type="button"
                onClick={() => setConfirmDelete(true)}
                disabled={pending}
              >
                Delete
              </button>
              <button
                className="btn btn-sm btn-quiet"
                type="button"
                onClick={() => setSelected(new Set())}
                style={{ marginLeft: "auto" }}
              >
                Clear
              </button>
            </div>
          )}
        </div>

        <aside className="inspector" aria-label={single ? "Photo details" : "Gallery settings"}>
          {single ? (
            <PhotoInspector
              key={single.id}
              galleryId={gallery.id}
              photo={single}
              thumb={thumbOf(single)}
              onMove={(d) => move(single.id, d)}
            />
          ) : (
            <>
              <section className="panel">
                <h2>Sharing</h2>
                <SharingList galleryId={gallery.id} sharing={sharing} />
              </section>
              <GallerySettings gallery={gallery} run={run} />
            </>
          )}
        </aside>
      </div>
    </div>
  );
}

function useThrottled(fn: () => void, ms: number) {
  const last = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  return useCallback(() => {
    const now = Date.now();
    if (now - last.current > ms) {
      last.current = now;
      fn();
    } else if (!timer.current) {
      timer.current = setTimeout(() => {
        timer.current = null;
        last.current = Date.now();
        fn();
      }, ms);
    }
  }, [fn, ms]);
}

function SectionBar({
  galleryId,
  sections,
  current,
  onChange,
  counts,
  run,
}: {
  galleryId: string;
  sections: { id: string; title: string }[];
  current: string;
  onChange: (s: string) => void;
  counts: EditorPhoto[];
  run: (fn: () => Promise<{ ok: boolean; error?: string }>) => void;
}) {
  const [dialog, setDialog] = useState<
    | { mode: "add" }
    | { mode: "edit"; section: { id: string; title: string } }
    | { mode: "delete"; section: { id: string; title: string } }
    | null
  >(null);
  const sectionMenu = (s: { id: string; title: string }) => setDialog({ mode: "edit", section: s });
  const close = () => setDialog(null);
  return (
    <>
      <TextDialog
        key={dialog?.mode === "edit" ? dialog.section.id : "add"}
        open={dialog?.mode === "add" || dialog?.mode === "edit"}
        title={dialog?.mode === "edit" ? "Rename section" : "Add a section"}
        label="Section name"
        initial={dialog?.mode === "edit" ? dialog.section.title : ""}
        confirmLabel={dialog?.mode === "edit" ? "Save" : "Add section"}
        onClose={close}
        onConfirm={(title) => {
          if (dialog?.mode === "edit")
            run(() => sectionAction(galleryId, "rename", { sectionId: dialog.section.id, title }));
          else run(() => sectionAction(galleryId, "create", { title }));
          close();
        }}
        extra={
          dialog?.mode === "edit" ? (
            <button
              className="btn btn-danger"
              type="button"
              onClick={() => setDialog({ mode: "delete", section: dialog.section })}
            >
              Delete section
            </button>
          ) : null
        }
      />
      <ConfirmDialog
        open={dialog?.mode === "delete"}
        title="Delete this section?"
        body={
          <p style={{ margin: 0 }}>
            “{dialog?.mode === "delete" ? dialog.section.title : ""}” will be removed. Its photos
            stay in the gallery.
          </p>
        }
        confirmLabel="Delete section"
        onClose={close}
        onConfirm={() => {
          if (dialog?.mode === "delete") {
            onChange("all");
            run(() => sectionAction(galleryId, "delete", { sectionId: dialog.section.id }));
          }
          close();
        }}
      />
      <div
        className="row"
        style={{ marginBottom: "var(--space-3)" }}
        role="group"
        aria-label="Show section"
      >
        <button
          className={`btn btn-sm ${current === "all" ? "" : "btn-quiet"}`}
          aria-pressed={current === "all"}
          type="button"
          onClick={() => onChange("all")}
        >
          All <span className="muted">{counts.length}</span>
        </button>
        {sections.map((s) => (
          <button
            key={s.id}
            className={`btn btn-sm ${current === s.id ? "" : "btn-quiet"}`}
            aria-pressed={current === s.id}
            type="button"
            onClick={() => onChange(s.id)}
            onDoubleClick={() => sectionMenu(s)}
          >
            {s.title}{" "}
            <span className="muted">{counts.filter((p) => p.sectionId === s.id).length}</span>
          </button>
        ))}
        {current !== "all" && (
          <button
            className="link"
            type="button"
            onClick={() => sectionMenu(sections.find((s) => s.id === current)!)}
          >
            Rename
          </button>
        )}
        <button className="link" type="button" onClick={() => setDialog({ mode: "add" })}>
          Add section
        </button>
      </div>
    </>
  );
}

function PhotoInspector({
  galleryId,
  photo,
  thumb,
  onMove,
}: {
  galleryId: string;
  photo: EditorPhoto;
  thumb: string | null;
  onMove: (delta: number) => void;
}) {
  return (
    <section className="panel stack">
      {thumb && (
        <img src={thumb} alt="" style={{ width: "100%", background: "var(--color-photo-matte)" }} />
      )}
      <div>
        <h2 style={{ wordBreak: "break-all" }}>{photo.filename}</h2>
        <p className="muted" style={{ margin: 0 }}>
          {photo.status === "ready"
            ? photo.width && photo.height
              ? `${photo.width} × ${photo.height}`
              : "Ready"
            : photo.status === "failed" || photo.status === "rejected"
              ? (photo.error ?? "Couldn't be processed")
              : "Preparing…"}
          {photo.hidden ? " · Hidden from clients" : ""}
        </p>
      </div>
      <ActionForm action={updatePhotoAction.bind(null, galleryId, photo.id)}>
        <FormMessage />
        <Field
          name="altText"
          label="Description for screen readers"
          defaultValue={photo.altText}
          hint="What's in the photo, in a sentence."
          maxLength={500}
        />
        <Field
          name="caption"
          label="Caption (shown to clients)"
          defaultValue={photo.caption}
          multiline
          maxLength={1000}
        />
        <SubmitButton variant="secondary">Save</SubmitButton>
      </ActionForm>
      <div className="row">
        <button className="btn btn-sm" type="button" onClick={() => onMove(-1)}>
          Move earlier
        </button>
        <button className="btn btn-sm" type="button" onClick={() => onMove(1)}>
          Move later
        </button>
      </div>
    </section>
  );
}

function GallerySettings({
  gallery,
  run,
}: {
  gallery: EditorGallery;
  run: (fn: () => Promise<{ ok: boolean; error?: string }>) => void;
}) {
  const initial = (THEME_IDS as readonly string[]).includes(gallery.theme)
    ? (gallery.theme as keyof typeof THEMES)
    : "monograph";
  const [theme, setTheme] = useState(initial);
  const [confirmDeleteGallery, setConfirmDeleteGallery] = useState(false);
  return (
    <section className="panel">
      <h2>Gallery</h2>
      <p className="panel-desc">How it looks and who can see it.</p>
      <ActionForm action={updateGalleryAction.bind(null, gallery.id)}>
        <FormMessage />
        <Field name="title" label="Name" defaultValue={gallery.title} required />
        <Field name="eventDate" label="Date" defaultValue={gallery.eventDate} />
        <Field name="subtitle" label="Subtitle" defaultValue={gallery.subtitle} />
        <Field
          name="description"
          label="Note to your client"
          defaultValue={gallery.description}
          multiline
        />
        <Field
          name="visibility"
          label="Who can see it"
          defaultValue={gallery.visibility}
          options={[
            { value: "unlisted", label: "People you share a link with" },
            { value: "private", label: "Only named clients" },
            { value: "public", label: "Everyone" },
          ]}
        />
        <div className="field">
          <label htmlFor="f-theme">Look</label>
          <select
            id="f-theme"
            name="theme"
            className="select"
            value={theme}
            onChange={(e) => setTheme(e.target.value as keyof typeof THEMES)}
          >
            {THEME_IDS.map((id) => (
              <option key={id} value={id}>
                {THEMES[id].name}
              </option>
            ))}
          </select>
          <span className="field-hint">{THEMES[theme].description}</span>
        </div>
        <Field
          key={theme}
          name="layout"
          label="Photo layout"
          defaultValue={
            theme === initial
              ? (gallery.themeOptions.layout ?? THEMES[theme].layouts[0])
              : THEMES[theme].layouts[0]
          }
          options={THEMES[theme].layouts.map((l) => ({
            value: l,
            label:
              {
                rows: "Rows (keeps proportions)",
                grid: "Grid (even squares)",
                masonry: "Masonry (columns)",
                sequence: "One at a time (story)",
              }[l] ?? l,
          }))}
        />
        <Field
          name="downloadPolicy"
          label="Downloads (most allowed)"
          defaultValue={gallery.downloadPolicy}
          hint="Each link or client can be limited further."
          options={[
            { value: "none", label: "No downloads" },
            { value: "web", label: "Web size" },
            { value: "original", label: "Full resolution" },
          ]}
        />
        <input type="hidden" name="watermarkField" value="1" />
        <label className="check">
          <input type="checkbox" name="watermark" defaultChecked={gallery.watermark} /> Watermark
          previews
          <span className="muted">(style is set in Settings)</span>
        </label>
        <Field
          name="expiresAt"
          label="Gallery closes on (optional)"
          type="date"
          defaultValue={gallery.expiresAt}
        />
        <Field
          name="slug"
          label="Web address"
          defaultValue={gallery.slug}
          hint={`/g/${gallery.slug}`}
        />
        <SubmitButton variant="secondary">Save</SubmitButton>
      </ActionForm>
      <div className="row" style={{ marginTop: "var(--space-5)" }}>
        {gallery.status !== "archived" ? (
          <button
            className="btn btn-sm"
            type="button"
            onClick={() => run(() => setGalleryStatusAction(gallery.id, "archived"))}
          >
            Archive
          </button>
        ) : (
          <button
            className="btn btn-sm"
            type="button"
            onClick={() => run(() => setGalleryStatusAction(gallery.id, "published"))}
          >
            Restore
          </button>
        )}
        <button
          className="btn btn-sm btn-danger"
          type="button"
          onClick={() => setConfirmDeleteGallery(true)}
        >
          Delete gallery
        </button>
      </div>
      <ConfirmDialog
        open={confirmDeleteGallery}
        title="Delete this gallery?"
        body={
          <p style={{ margin: 0 }}>
            Every link to it stops working now. Its photos are permanently removed after 30 days.
          </p>
        }
        typeToConfirm={gallery.title}
        confirmLabel="Delete gallery"
        onClose={() => setConfirmDeleteGallery(false)}
        onConfirm={() => run(() => deleteGalleryAction(gallery.id))}
      />
    </section>
  );
}
