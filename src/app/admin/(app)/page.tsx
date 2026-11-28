import Link from "next/link";
import { listGalleries } from "@/server/services/galleries";
import { getSettings } from "@/server/settings";
import { requireAdminPage } from "@/web/actor";
import { NewGalleryButton } from "@/ui/admin/new-gallery";

export const metadata = { title: "Galleries" };

function statusBadge(g: { status: string; visibility: string }, shared: boolean) {
  if (g.status === "archived") return <span className="badge">Archived</span>;
  if (g.status === "draft") return <span className="badge">Not shared yet</span>;
  if (g.visibility === "public")
    return (
      <span className="badge" data-tone="success">
        Public
      </span>
    );
  return shared ? (
    <span className="badge" data-tone="success">
      Shared
    </span>
  ) : (
    <span className="badge">Published</span>
  );
}

export default async function GalleriesPage() {
  const admin = await requireAdminPage();
  const [rows, settings] = await Promise.all([listGalleries(admin), getSettings()]);
  const anyShared = rows.some(
    (r) => r.shareCount + r.clientCount > 0 || r.gallery.visibility === "public",
  );
  const checklist = [
    { done: Boolean(settings.logoAssetId), label: "Add your logo", href: "/admin/settings" },
    {
      done: Boolean(settings.websiteUrl),
      label: "Link back to your website",
      href: "/admin/settings",
    },
    { done: rows.length > 0, label: "Create your first gallery", href: null },
    {
      done: anyShared,
      label: "Share a gallery with a client",
      href: rows[0] ? `/admin/galleries/${rows[0].gallery.id}` : null,
    },
  ];
  const showChecklist = checklist.some((c) => !c.done);
  return (
    <>
      <div className="adm-page-head">
        <div>
          <h1>Galleries</h1>
          <p className="adm-meta">{rows.length === 1 ? "1 gallery" : `${rows.length} galleries`}</p>
        </div>
        <div className="adm-actions">
          <NewGalleryButton />
        </div>
      </div>

      {showChecklist && (
        <section
          className="panel"
          aria-labelledby="getting-started"
          style={{ marginBottom: "var(--space-5)" }}
        >
          <h2 id="getting-started">Getting started</h2>
          <p className="panel-desc">A few steps and you&apos;re ready for clients.</p>
          <ul className="checklist">
            {checklist.map((c) => (
              <li key={c.label} data-done={c.done}>
                <span className="checklist-mark" aria-hidden="true">
                  {c.done ? "✓" : ""}
                </span>
                <span className="sr-only">{c.done ? "Done: " : "To do: "}</span>
                {c.href && !c.done ? (
                  <Link className="link" href={c.href}>
                    {c.label}
                  </Link>
                ) : (
                  <span>{c.label}</span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {rows.length === 0 ? (
        <div className="empty">
          <h2>Create your first gallery</h2>
          <p>Give it a name, drop in your photos, and press Share when you&apos;re ready.</p>
          <NewGalleryButton />
        </div>
      ) : (
        <div className="gal-list">
          {rows.map(({ gallery: g, photoCount, readyCount, shareCount, clientCount, cover }) => (
            <Link key={g.id} className="gal-card" href={`/admin/galleries/${g.id}`}>
              <div className="gal-card-img">
                {cover ? <img src={cover} alt="" loading="lazy" /> : null}
              </div>
              <div className="gal-card-title">{g.title}</div>
              <div className="gal-card-meta">
                <span>
                  {photoCount} photo{photoCount === 1 ? "" : "s"}
                  {readyCount < photoCount ? ` · ${photoCount - readyCount} processing` : ""}
                </span>
                {statusBadge(g, shareCount + clientCount > 0)}
              </div>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
