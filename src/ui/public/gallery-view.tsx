"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
  type CSSProperties,
} from "react";
import {
  addCommentAction,
  archiveAction,
  archiveStatusAction,
  checkoutAction,
  commentsAction,
  favoriteAction,
  moreImagesAction,
  orderArchiveAction,
  submitAction,
} from "@/app/g/[slug]/actions";
import type { GalleryView as View } from "@/server/services/viewing";

type Img = {
  src: string;
  srcSet: string;
  thumb: string;
  width: number;
  height: number;
  placeholder: string | null;
};
type Photo = Omit<View["photos"][number], "alt"> & { alt: string };

const PAGE = 120;
const SIZES = "(min-width: 1200px) 33vw, (min-width: 700px) 50vw, 100vw";

function Heart({ filled }: { filled: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="1.8"
    >
      <path d="M12 20.5s-7.5-4.6-9.3-9.2C1.4 7.9 3.6 4.5 7 4.5c2 0 3.6 1.1 5 3 1.4-1.9 3-3 5-3 3.4 0 5.6 3.4 4.3 6.8-1.8 4.6-9.3 9.2-9.3 9.2z" />
    </svg>
  );
}

export function GalleryView({ view, layout }: { view: View; layout: string }) {
  const { gallery, proofing } = view;
  const allPhotos = useMemo<Photo[]>(
    () =>
      view.photos.map((p, i) => ({
        ...p,
        alt: p.alt || `${gallery.title}, photo ${i + 1} of ${view.photos.length}`,
      })),
    [view.photos, gallery.title],
  );
  const [images, setImages] = useState<Record<string, Img>>(() =>
    Object.fromEntries(view.photos.filter((p) => p.image).map((p) => [p.id, p.image!])),
  );
  const [favorites, setFavorites] = useState<Set<string>>(() => new Set(view.favorites));
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const [rendered, setRendered] = useState(PAGE);
  const [status, setStatus] = useState(proofing?.status ?? null);
  const [message, setMessage] = useState<{ tone: "error" | "info"; text: string } | null>(null);
  const [, start] = useTransition();
  const lastFocus = useRef<HTMLElement | null>(null);
  const loading = useRef(new Set<string>());

  const canFavorite =
    Boolean(proofing?.canFavorite) && status !== "submitted" && status !== "closed";
  const list = useMemo(
    () => (onlyFavorites ? allPhotos.filter((p) => favorites.has(p.id)) : allPhotos),
    [onlyFavorites, allPhotos, favorites],
  );

  /** Fetch signed URLs for photos about to be shown (keeps the first page light). */
  const ensureImages = useCallback(
    (ids: string[]) => {
      const missing = ids.filter((id) => !images[id] && !loading.current.has(id));
      if (!missing.length) return;
      for (const id of missing) loading.current.add(id);
      void moreImagesAction(gallery.id, missing.slice(0, 300)).then((r) => {
        if (r.ok) setImages((prev) => ({ ...prev, ...(r.data as Record<string, Img>) }));
        for (const id of missing) loading.current.delete(id);
      });
    },
    [gallery.id, images],
  );

  // Progressive rendering: add PAGE more photos when the sentinel scrolls into view.
  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting))
          setRendered((n) => Math.min(list.length, n + PAGE));
      },
      { rootMargin: "1200px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [list.length]);
  useEffect(
    () => ensureImages(list.slice(0, rendered + PAGE).map((p) => p.id)),
    [list, rendered, ensureImages],
  );

  const toggleFavorite = (photo: Photo) => {
    if (!canFavorite) return;
    const on = !favorites.has(photo.id);
    if (on && proofing?.selectionLimit && favorites.size >= proofing.selectionLimit) {
      setMessage({
        tone: "error",
        text: `You've picked ${proofing.selectionLimit}, which is the limit. Remove one to choose another.`,
      });
      return;
    }
    setFavorites((prev) => {
      const next = new Set(prev);
      if (on) next.add(photo.id);
      else next.delete(photo.id);
      return next;
    });
    start(async () => {
      const r = await favoriteAction(gallery.id, photo.id, on);
      if (!r.ok) {
        setMessage({ tone: "error", text: r.error });
        setFavorites((prev) => {
          const next = new Set(prev);
          if (on) next.delete(photo.id);
          else next.add(photo.id);
          return next;
        });
      }
    });
  };

  const submit = () => {
    if (
      !window.confirm(
        `Send your ${favorites.size} pick${favorites.size === 1 ? "" : "s"} to ${view.studio.name}? You won't be able to change them afterwards.`,
      )
    )
      return;
    start(async () => {
      const r = await submitAction(gallery.id);
      if (r.ok) {
        setStatus("submitted");
        setMessage({
          tone: "info",
          text: `Sent. ${view.studio.name} has your ${r.data.count} picks.`,
        });
      } else setMessage({ tone: "error", text: r.error });
    });
  };

  const openAt = (i: number, el: HTMLElement) => {
    lastFocus.current = el;
    setOpen(i);
  };
  const close = () => {
    setOpen(null);
    requestAnimationFrame(() => lastFocus.current?.focus());
  };

  const sections = view.sections.filter((s) => list.some((p) => p.sectionId === s.id));
  const groups = sections.length
    ? [{ id: null as string | null, title: null as string | null }, ...sections]
        .map((s) => ({
          ...s,
          photos: list.filter((p) =>
            s.id
              ? p.sectionId === s.id
              : !p.sectionId || !sections.some((x) => x.id === p.sectionId),
          ),
        }))
        .filter((g) => g.photos.length)
    : [{ id: null, title: null, photos: list }];

  let index = 0;
  let budget = rendered;
  const galleryProduct = view.products.find((p) => p.kind === "gallery_download");

  return (
    <>
      {sections.length > 1 && (
        <ol className="sec-index" aria-label="Sections">
          {sections.map((s) => (
            <li key={s.id}>
              <a href={`#section-${s.id}`}>{s.title}</a>
            </li>
          ))}
        </ol>
      )}
      <div
        className="row"
        style={{
          padding: "0 var(--gutter) var(--space-5)",
          display: "flex",
          gap: "var(--space-3)",
          flexWrap: "wrap",
          alignItems: "center",
        }}
      >
        <span style={{ color: "var(--color-text-muted)", fontSize: "var(--text-sm)" }}>
          {view.photos.length} photo{view.photos.length === 1 ? "" : "s"}
        </span>
        <span
          style={{ marginLeft: "auto", display: "flex", gap: "var(--space-2)", flexWrap: "wrap" }}
        >
          {view.downloads !== "none" && (
            <DownloadAll
              galleryId={gallery.id}
              quality={view.downloads === "original" ? "original" : "web"}
              scope="gallery"
              label="Download all"
            />
          )}
          {galleryProduct && view.downloads !== "original" && (
            <BuyButton
              galleryId={gallery.id}
              items={[{ productId: galleryProduct.id }]}
              label={`${galleryProduct.name} · ${price(galleryProduct.priceMinor, galleryProduct.currency)}`}
            />
          )}
        </span>
      </div>

      <main id="content">
        {groups.map((g) => {
          const shown = g.photos.slice(0, Math.max(0, budget));
          budget -= shown.length;
          return (
            <section key={g.id ?? "main"} aria-labelledby={g.title ? `section-${g.id}` : undefined}>
              {g.title && (
                <h2 className="sec-title" id={`section-${g.id}`}>
                  <span className="sec-num">
                    {String(sections.findIndex((x) => x.id === g.id) + 1).padStart(2, "0")}
                  </span>
                  {g.title}
                </h2>
              )}
              <div className="photos" data-layout={layout}>
                {shown.map((p) => {
                  const i = index++;
                  const img = images[p.id];
                  const fav = favorites.has(p.id);
                  return (
                    <div
                      key={p.id}
                      className="photo-cell"
                      style={
                        {
                          "--ar": p.width / p.height,
                          contentVisibility: "auto",
                          containIntrinsicSize: "auto 300px",
                        } as CSSProperties
                      }
                    >
                      <button
                        className="photo"
                        type="button"
                        onClick={(e) => openAt(i, e.currentTarget)}
                        aria-label={`Open ${p.alt}`}
                      >
                        {img ? (
                          <img
                            src={img.thumb}
                            srcSet={img.srcSet}
                            sizes={SIZES}
                            alt={p.alt}
                            loading={i < 8 ? "eager" : "lazy"}
                            decoding="async"
                            width={p.width}
                            height={p.height}
                            style={
                              img.placeholder
                                ? { backgroundImage: `url(${img.placeholder})` }
                                : undefined
                            }
                          />
                        ) : null}
                      </button>
                      {canFavorite && (
                        <button
                          className="fav"
                          type="button"
                          aria-pressed={fav}
                          aria-label={
                            fav ? `Remove ${p.alt} from your picks` : `Add ${p.alt} to your picks`
                          }
                          onClick={() => toggleFavorite(p)}
                        >
                          <Heart filled={fav} />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
        <div ref={sentinel} aria-hidden="true" style={{ height: 1 }} />
        {list.length === 0 && (
          <p className="pnote">
            {onlyFavorites ? "You haven't picked any photos yet." : "Photos will appear here soon."}
          </p>
        )}
      </main>

      {message && (
        <p
          className="pnote"
          role={message.tone === "error" ? "alert" : "status"}
          style={{ color: message.tone === "error" ? "var(--color-danger)" : undefined }}
        >
          {message.text}
        </p>
      )}

      {proofing && (
        <div className="proofbar" role="region" aria-label="Your picks">
          <span className="proofbar-count" aria-live="polite">
            {favorites.size}
            {proofing.selectionLimit ? ` of ${proofing.selectionLimit}` : ""} picked
          </span>
          {status === "submitted" && (
            <span style={{ color: "var(--color-text-muted)" }}>Sent to {view.studio.name}</span>
          )}
          <span className="proofbar-end">
            <button
              className="pbtn"
              type="button"
              aria-pressed={onlyFavorites}
              onClick={() => (setOnlyFavorites((v) => !v), setRendered(PAGE))}
            >
              {onlyFavorites ? "Show all" : "Show my picks"}
            </button>
            {status === "submitted" && view.downloads !== "none" && favorites.size > 0 && (
              <DownloadAll
                galleryId={gallery.id}
                quality={view.downloads === "original" ? "original" : "web"}
                scope="selection"
                label="Download my picks"
              />
            )}
            {canFavorite && (
              <button
                className="pbtn pbtn-primary"
                type="button"
                onClick={submit}
                disabled={favorites.size === 0}
              >
                Send my picks
              </button>
            )}
          </span>
        </div>
      )}

      {open !== null && list[open] && (
        <Viewer
          photos={list}
          index={open}
          images={images}
          ensureImages={ensureImages}
          onIndex={setOpen}
          onClose={close}
          favorites={favorites}
          canFavorite={canFavorite}
          onFavorite={toggleFavorite}
          downloads={view.downloads}
          canComment={Boolean(proofing?.canComment)}
          galleryId={gallery.id}
          photoProduct={
            view.downloads === "none" || view.downloads === "web"
              ? view.products.find((p) => p.kind === "photo_download")
              : undefined
          }
        />
      )}
    </>
  );
}

const price = (minor: number, currency: string) =>
  new Intl.NumberFormat(undefined, { style: "currency", currency: currency.toUpperCase() }).format(
    minor / 100,
  );

function Viewer(props: {
  photos: Photo[];
  index: number;
  images: Record<string, Img>;
  ensureImages: (ids: string[]) => void;
  onIndex: (i: number) => void;
  onClose: () => void;
  favorites: Set<string>;
  canFavorite: boolean;
  onFavorite: (p: Photo) => void;
  downloads: string;
  canComment: boolean;
  galleryId: string;
  photoProduct?: View["products"][number];
}) {
  const { photos, index, images, onIndex, onClose } = props;
  const photo = photos[index]!;
  const img = images[photo.id];
  const ref = useRef<HTMLDivElement>(null);
  const [showComments, setShowComments] = useState(false);
  const touch = useRef<number | null>(null);
  const go = useCallback(
    (d: number) => onIndex(Math.max(0, Math.min(photos.length - 1, index + d))),
    [index, onIndex, photos.length],
  );

  useEffect(() => {
    ref.current?.focus();
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  // Preload neighbours.
  useEffect(() => {
    const near = [photos[index - 1], photos[index + 1], photos[index + 2]]
      .filter(Boolean)
      .map((p) => p!.id);
    props.ensureImages([photo.id, ...near]);
    for (const id of near) {
      const n = images[id];
      if (n) new Image().src = n.src;
    }
  }, [index, photos, photo.id, images, props]);

  return (
    <div
      ref={ref}
      className="viewer"
      role="dialog"
      aria-modal="true"
      aria-label={`Photo ${index + 1} of ${photos.length}`}
      tabIndex={-1}
      onKeyDown={(e) => {
        if ((e.target as HTMLElement).tagName === "INPUT") return;
        if (e.key === "Escape") onClose();
        else if (e.key === "ArrowRight") go(1);
        else if (e.key === "ArrowLeft") go(-1);
        else if ((e.key === "f" || e.key === "F") && props.canFavorite) props.onFavorite(photo);
        else if (e.key === "Tab") {
          const f = [
            ...(ref.current?.querySelectorAll<HTMLElement>("button, a[href], input") ?? []),
          ];
          if (!f.length) return;
          const first = f[0]!;
          const last = f[f.length - 1]!;
          if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last.focus();
          } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
          }
        }
      }}
    >
      <div className="viewer-top">
        <span aria-live="polite">
          {index + 1} / {photos.length}
        </span>
        <button className="ibtn" type="button" onClick={onClose}>
          Close <span className="sr-only">viewer</span>
        </button>
      </div>
      <div
        className="viewer-stage"
        onTouchStart={(e) => (touch.current = e.touches[0]?.clientX ?? null)}
        onTouchEnd={(e) => {
          const start = touch.current;
          const end = e.changedTouches[0]?.clientX;
          if (start !== null && end !== undefined && Math.abs(end - start) > 50)
            go(end < start ? 1 : -1);
          touch.current = null;
        }}
      >
        {img ? (
          <img key={photo.id} src={img.src} srcSet={img.srcSet} sizes="100vw" alt={photo.alt} />
        ) : (
          <span>Loading…</span>
        )}
        {index > 0 && (
          <button
            className="viewer-prev"
            type="button"
            onClick={() => go(-1)}
            aria-label="Previous photo"
          >
            <span aria-hidden="true">‹</span>
          </button>
        )}
        {index < photos.length - 1 && (
          <button
            className="viewer-next"
            type="button"
            onClick={() => go(1)}
            aria-label="Next photo"
          >
            <span aria-hidden="true">›</span>
          </button>
        )}
      </div>
      <div>
        <div className="viewer-bottom">
          <span className="viewer-caption">{photo.caption}</span>
          <span className="viewer-actions">
            {props.canFavorite && (
              <button
                className="ibtn"
                type="button"
                aria-pressed={props.favorites.has(photo.id)}
                onClick={() => props.onFavorite(photo)}
              >
                <span style={{ width: 20, height: 20, display: "inline-block" }}>
                  <Heart filled={props.favorites.has(photo.id)} />
                </span>
                {props.favorites.has(photo.id) ? "Picked" : "Pick"}
              </button>
            )}
            {props.canComment && (
              <button
                className="ibtn"
                type="button"
                aria-expanded={showComments}
                onClick={() => setShowComments((v) => !v)}
              >
                Comment
              </button>
            )}
            {props.downloads !== "none" && (
              <a
                className="ibtn"
                href={`/d/${photo.id}?q=${props.downloads === "original" ? "original" : "web"}`}
                download
              >
                Download
              </a>
            )}
            {props.photoProduct && (
              <BuyButton
                galleryId={props.galleryId}
                items={[{ productId: props.photoProduct.id, photoId: photo.id }]}
                label={`Buy · ${price(props.photoProduct.priceMinor, props.photoProduct.currency)}`}
                small
              />
            )}
          </span>
        </div>
        {showComments && <Comments key={photo.id} galleryId={props.galleryId} photoId={photo.id} />}
      </div>
    </div>
  );
}

function Comments({ galleryId, photoId }: { galleryId: string; photoId: string }) {
  const [items, setItems] = useState<{ id: string; author: string; body: string }[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  useEffect(() => {
    void commentsAction(galleryId, photoId).then((r) =>
      r.ok ? setItems(r.data) : setError(r.error),
    );
  }, [galleryId, photoId]);
  return (
    <div className="comments">
      {items?.length === 0 && (
        <span style={{ color: "var(--color-text-muted)" }}>
          No comments yet. Ask for a crop, a black-and-white version, anything.
        </span>
      )}
      {items?.map((c) => (
        <div key={c.id}>
          <strong>{c.author === "client" ? "You" : "Photographer"}:</strong> {c.body}
        </div>
      ))}
      {error && <span role="alert">{error}</span>}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const body = String(new FormData(form).get("body") ?? "");
          start(async () => {
            const r = await addCommentAction(galleryId, photoId, body);
            if (r.ok) {
              setItems((prev) => [...(prev ?? []), { id: r.data.id, author: "client", body }]);
              form.reset();
              setError(null);
            } else setError(r.error);
          });
        }}
      >
        <label className="sr-only" htmlFor="comment-body">
          Your comment
        </label>
        <input
          id="comment-body"
          name="body"
          placeholder="Write a comment"
          maxLength={2000}
          required
        />
        <button className="pbtn" type="submit" disabled={pending}>
          Send
        </button>
      </form>
    </div>
  );
}

type Archive = {
  archiveId: string;
  status: string;
  photoCount: number;
  totalBytes: number;
  parts: { partNumber: number; status: string; bytes: number; url: string | null }[];
};

const mb = (b: number) =>
  b > 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(b / 1e6))} MB`;

/** "Preparing your download (3 of 9 parts ready)" — ADR-0006. */
export function DownloadAll({
  galleryId,
  quality,
  scope,
  label,
  grant,
}: {
  galleryId: string;
  quality: "web" | "original";
  scope: "gallery" | "selection" | "order";
  label: string;
  grant?: string;
}) {
  const [archive, setArchive] = useState<Archive | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  useEffect(() => {
    if (!archive || archive.status === "ready" || archive.status === "failed") return;
    const id = setInterval(async () => {
      const r = await archiveStatusAction(galleryId, archive.archiveId, grant);
      if (r.ok) setArchive(r.data);
    }, 3000);
    return () => clearInterval(id);
  }, [archive, galleryId, grant]);
  const begin = () =>
    start(async () => {
      setError(null);
      const r =
        scope === "order"
          ? await orderArchiveAction(galleryId, quality, grant!)
          : await archiveAction(galleryId, scope, quality);
      if (r.ok) setArchive(r.data);
      else setError(r.error);
    });
  if (!archive)
    return (
      <>
        <button className="pbtn" type="button" onClick={begin} disabled={pending}>
          {pending ? "Starting…" : label}
        </button>
        {error && (
          <span role="alert" style={{ color: "var(--color-danger)", fontSize: "var(--text-sm)" }}>
            {error}
          </span>
        )}
      </>
    );
  const ready = archive.parts.filter((p) => p.status === "ready").length;
  return (
    <div className="pub-panel" role="status" style={{ margin: 0, flexBasis: "100%" }}>
      <strong>
        {archive.status === "ready"
          ? `Your download is ready (${archive.photoCount} photos, ${mb(archive.totalBytes)})`
          : archive.status === "failed"
            ? "We couldn't prepare the download. Try again later."
            : `Preparing your download… ${archive.parts.length > 1 ? `${ready} of ${archive.parts.length} parts ready` : ""}`}
      </strong>
      {archive.parts.length > 1 && archive.status !== "failed" && (
        <span style={{ color: "var(--color-text-muted)", fontSize: "var(--text-sm)" }}>
          Large galleries come in parts. Download each one; together they contain every photo.
        </span>
      )}
      <ul className="parts">
        {archive.parts.map((p) => (
          <li key={p.partNumber}>
            {p.url ? (
              <a className="pbtn" href={p.url}>
                Download{archive.parts.length > 1 ? ` part ${p.partNumber}` : ""} ({mb(p.bytes)})
              </a>
            ) : (
              <span style={{ color: "var(--color-text-muted)" }}>
                {archive.parts.length > 1 ? `Part ${p.partNumber}: ` : ""}preparing…
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function BuyButton({
  galleryId,
  items,
  label,
  small,
}: {
  galleryId: string;
  items: { productId: string; photoId?: string }[];
  label: string;
  small?: boolean;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <button
        className={small ? "ibtn" : "pbtn pbtn-primary"}
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await checkoutAction(galleryId, items, "");
            if (r.ok) window.location.href = r.data.url;
            else setError(r.error);
          })
        }
      >
        {pending ? "Opening checkout…" : label}
      </button>
      {error && (
        <span role="alert" style={{ color: "var(--color-danger)", fontSize: "var(--text-sm)" }}>
          {error}
        </span>
      )}
    </>
  );
}
