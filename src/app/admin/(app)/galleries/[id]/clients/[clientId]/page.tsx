import Link from "next/link";
import { notFound } from "next/navigation";
import { AppError } from "@/server/errors";
import { isUuid } from "@/server/ids";
import { getGallery } from "@/server/services/galleries";
import { clientSelections } from "@/server/services/viewing";
import { CopyField } from "@/ui/admin/share-dialog";
import { ActionForm, Field, FormMessage, SubmitButton } from "@/ui/forms";
import { replyAction } from "../../../../actions";
import { requireAdminPage } from "@/web/actor";

export const metadata = { title: "Client picks" };

export default async function ClientPicksPage({
  params,
}: {
  params: Promise<{ id: string; clientId: string }>;
}) {
  const admin = await requireAdminPage();
  const { id, clientId } = await params;
  if (!isUuid(id) || !isUuid(clientId)) notFound();
  const [gallery, data] = await Promise.all([
    getGallery(id),
    clientSelections(admin, id, clientId),
  ]).catch((e) => {
    if (e instanceof AppError && e.code === "not_found") notFound();
    throw e;
  });
  const { session, photos, lightroomFilter, conversations } = data;
  return (
    <>
      <div className="adm-page-head">
        <div>
          <Link className="adm-crumb" href={`/admin/galleries/${gallery.id}`}>
            {gallery.title} /
          </Link>
          <h1>{session.clientName}&apos;s picks</h1>
          <p className="adm-meta">
            {photos.length} picked{session.selectionLimit ? ` of ${session.selectionLimit}` : ""} ·{" "}
            {session.status === "submitted"
              ? `Sent ${session.submittedAt?.toLocaleDateString()}`
              : session.status === "invited"
                ? "Hasn't opened the gallery yet"
                : "Still choosing"}
          </p>
        </div>
      </div>
      {photos.length === 0 ? (
        <div className="empty">
          <h2>No picks yet</h2>
          <p>When {session.clientName} hearts photos, they&apos;ll show up here.</p>
        </div>
      ) : (
        <div className="editor">
          <div className="pg">
            {photos.map((p) => (
              <figure key={p.id} style={{ margin: 0 }}>
                <div className="pg-item" style={{ cursor: "default" }}>
                  {p.thumb && <img src={p.thumb} alt="" loading="lazy" />}
                </div>
                <figcaption className="muted" style={{ fontSize: "var(--text-xs)", marginTop: 4 }}>
                  <span style={{ wordBreak: "break-all" }}>{p.filename}</span>
                  {p.comments.map((c, i) => (
                    <span key={i} style={{ display: "block", color: "var(--color-text)" }}>
                      “{c.body}”
                    </span>
                  ))}
                </figcaption>
              </figure>
            ))}
          </div>
          <aside className="inspector">
            <section className="panel stack">
              <h2>Find these in Lightroom</h2>
              <p className="panel-desc">
                Copy the filenames, then paste them into Lightroom&apos;s Library filter (Text →
                Filename → Contains).
              </p>
              <CopyField value={lightroomFilter} label="Filenames" hint="Separated by commas." />
            </section>
          </aside>
        </div>
      )}
      {conversations.length > 0 && (
        <section
          className="panel"
          aria-labelledby="conversations"
          style={{ marginTop: "var(--space-6)" }}
        >
          <h2 id="conversations">Comments</h2>
          <p className="panel-desc">
            Reply here; {session.clientName} sees your answer under the photo.
          </p>
          <div className="stack" style={{ gap: "var(--space-5)" }}>
            {conversations.map((c) => (
              <div
                key={c.photoId}
                className="row"
                style={{ alignItems: "flex-start", gap: "var(--space-4)" }}
              >
                <div style={{ width: 96, flex: "none", background: "var(--color-photo-matte)" }}>
                  {c.thumb && <img src={c.thumb} alt="" />}
                </div>
                <div className="stack" style={{ flex: 1, minWidth: "14rem" }}>
                  <div className="muted" style={{ fontSize: "var(--text-sm)" }}>
                    {c.filename}
                    {c.picked ? " · picked" : ""}
                  </div>
                  {c.comments.map((m, i) => (
                    <div key={i}>
                      <strong>{m.author === "client" ? session.clientName : "You"}:</strong>{" "}
                      {m.body}
                    </div>
                  ))}
                  <ActionForm
                    action={replyAction.bind(null, gallery.id, session.id, c.photoId)}
                    resetOnSuccess
                  >
                    <FormMessage />
                    <Field name="body" label="Reply" maxLength={2000} />
                    <SubmitButton variant="secondary" pendingLabel="Sending…">
                      Send reply
                    </SubmitButton>
                  </ActionForm>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </>
  );
}
