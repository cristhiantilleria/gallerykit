import { listGalleries } from "@/server/services/galleries";
import { listOrders, listProducts } from "@/server/services/commerce";
import { ProductToggle } from "@/ui/admin/product-toggle";
import { ActionForm, Field, FormMessage, SubmitButton } from "@/ui/forms";
import { requireAdminPage } from "@/web/actor";
import { requireModulePage } from "@/web/modules";
import { createProductAction } from "../actions";

export const metadata = { title: "Orders" };

const money = (minor: number, currency: string) =>
  new Intl.NumberFormat(undefined, { style: "currency", currency: currency.toUpperCase() }).format(
    minor / 100,
  );

export default async function OrdersPage() {
  await requireModulePage("commerce");
  const admin = await requireAdminPage();
  const [orders, products, galleries] = await Promise.all([
    listOrders(admin),
    listProducts(admin),
    listGalleries(admin),
  ]);
  const paid = orders.filter((o) => o.order.status === "fulfilled");
  return (
    <>
      <div className="adm-page-head">
        <div>
          <h1>Orders</h1>
          <p className="adm-meta">
            {paid.length} paid order{paid.length === 1 ? "" : "s"}
            {paid[0]
              ? ` · ${money(
                  paid.reduce((s, o) => s + o.order.totalMinor, 0),
                  paid[0].order.currency,
                )} total`
              : ""}
          </p>
        </div>
      </div>
      <div className="editor">
        <div>
          {orders.length === 0 ? (
            <div className="empty">
              <h2>No orders yet</h2>
              <p>
                When a client buys downloads, the order appears here and they get a download link
                automatically.
              </p>
            </div>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">Order</th>
                    <th scope="col">Gallery</th>
                    <th scope="col">Customer</th>
                    <th scope="col">Total</th>
                    <th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {orders.map(({ order: o, galleryTitle, items }) => (
                    <tr key={o.id}>
                      <td className="mono">{o.number}</td>
                      <td>{galleryTitle}</td>
                      <td>{o.customerEmail ?? <span className="muted">—</span>}</td>
                      <td>
                        {money(o.totalMinor, o.currency)}{" "}
                        <span className="muted">
                          · {items} item{items === 1 ? "" : "s"}
                        </span>
                      </td>
                      <td>
                        <span
                          className="badge"
                          data-tone={
                            o.status === "fulfilled"
                              ? "success"
                              : o.status === "refunded"
                                ? "danger"
                                : undefined
                          }
                        >
                          {o.status === "fulfilled"
                            ? "Paid"
                            : o.status === "pending"
                              ? "Awaiting payment"
                              : o.status[0]!.toUpperCase() + o.status.slice(1)}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
        <aside className="inspector">
          <section className="panel stack">
            <h2>What clients can buy</h2>
            {products.length === 0 && <p className="muted">Nothing for sale yet.</p>}
            {products.map((p) => (
              <div key={p.id} className="row" style={{ justifyContent: "space-between" }}>
                <span>
                  {p.name} <span className="muted">{money(p.priceMinor, p.currency)}</span>
                </span>
                <ProductToggle id={p.id} active={p.active} />
              </div>
            ))}
          </section>
          <section className="panel">
            <h2>Add something to sell</h2>
            <ActionForm action={createProductAction} resetOnSuccess>
              <FormMessage />
              <Field name="name" label="Name" placeholder="Digital download" required />
              <Field
                name="kind"
                label="What they get"
                options={[
                  { value: "photo_download", label: "One photo" },
                  { value: "gallery_download", label: "The whole gallery" },
                ]}
              />
              <Field
                name="quality"
                label="Size"
                options={[
                  { value: "original", label: "Full resolution" },
                  { value: "web", label: "Web size" },
                ]}
              />
              <Field
                name="price"
                label="Price"
                type="number"
                inputMode="numeric"
                placeholder="25"
                required
              />
              <Field
                name="galleryId"
                label="Available in"
                options={[
                  { value: "", label: "All galleries" },
                  ...galleries.map((g) => ({ value: g.gallery.id, label: g.gallery.title })),
                ]}
              />
              <SubmitButton variant="secondary">Add</SubmitButton>
            </ActionForm>
          </section>
        </aside>
      </div>
    </>
  );
}
