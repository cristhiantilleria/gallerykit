import Link from "next/link";
import { listClients } from "@/server/services/viewing";
import { requireAdminPage } from "@/web/actor";

export const metadata = { title: "Clients" };

export default async function ClientsPage() {
  const admin = await requireAdminPage();
  const clients = await listClients(admin);
  return (
    <>
      <div className="adm-page-head">
        <div>
          <h1>Clients</h1>
          <p className="adm-meta">Everyone you&apos;ve invited to pick favorites.</p>
        </div>
      </div>
      {clients.length === 0 ? (
        <div className="empty">
          <h2>Invite your first client</h2>
          <p>Open a gallery, press Share, and choose “A client who picks favorites”.</p>
          <Link className="btn btn-primary" href="/admin">
            Go to galleries
          </Link>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Client</th>
                <th scope="col">Gallery</th>
                <th scope="col">Picks</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {clients.map((c) => (
                <tr key={c.id}>
                  <td>
                    <Link className="link" href={`/admin/galleries/${c.galleryId}/clients/${c.id}`}>
                      {c.clientName}
                    </Link>
                    {c.clientEmail && <div className="muted">{c.clientEmail}</div>}
                  </td>
                  <td>
                    <Link href={`/admin/galleries/${c.galleryId}`}>{c.galleryTitle}</Link>
                  </td>
                  <td>
                    {c.picks}
                    {c.selectionLimit ? ` of ${c.selectionLimit}` : ""}
                    {c.comments ? (
                      <span className="muted">
                        {" "}
                        · {c.comments} comment{c.comments === 1 ? "" : "s"}
                      </span>
                    ) : null}
                  </td>
                  <td>
                    {c.status === "submitted" ? (
                      <span className="badge" data-tone="success">
                        Sent picks
                      </span>
                    ) : c.status === "invited" ? (
                      <span className="badge">Not opened yet</span>
                    ) : (
                      <span className="badge" data-tone="warning">
                        Choosing
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
