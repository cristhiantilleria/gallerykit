import "@/ui/public/public.css";
import Link from "next/link";
import { orderByAccessToken } from "@/server/services/commerce";
import { getSettings } from "@/server/settings";
import { PublicFooter, PublicNav, PublicShell } from "@/ui/public/brand";
import { DownloadAll } from "@/ui/public/gallery-view";

export const metadata = { title: "Your order", robots: { index: false, follow: false } };

/** Receipt + downloads. Shows status only; fulfillment happens in the verified webhook. */
export default async function OrderPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const [data, s] = await Promise.all([orderByAccessToken(token), getSettings()]);
  const studio = {
    name: s.studioName,
    websiteUrl: s.websiteUrl,
    websiteLabel: s.websiteLinkLabel,
    logoAssetId: s.logoAssetId,
    showCredit: s.showCredit,
    brand: s.brandTokens,
  };
  const fulfilled = data?.order.status === "fulfilled" && data.grant;
  return (
    <PublicShell theme={data?.gallery?.theme ?? s.defaultTheme} studio={studio}>
      <PublicNav studio={studio} />
      <main id="content" className="pub-center">
        <div>
          {!data ? (
            <>
              <h1>Order not found</h1>
              <p>Check the link in your receipt email.</p>
            </>
          ) : fulfilled ? (
            <>
              <h1>Thank you</h1>
              <p>Order {data.order.number}. Bookmark this page — it&apos;s your download link.</p>
              <div
                className="stack"
                style={{ display: "grid", gap: "var(--space-3)", justifyItems: "center" }}
              >
                {data.grant!.photoIds?.length === 1 ? (
                  <a
                    className="pbtn pbtn-primary"
                    href={`/d/${data.grant!.photoIds[0]}?q=${data.grant!.quality}&g=${encodeURIComponent(token)}`}
                  >
                    Download your photo
                  </a>
                ) : (
                  <DownloadAll
                    galleryId={data.order.galleryId}
                    quality={data.grant!.quality}
                    scope="order"
                    grant={token}
                    label={`Download ${data.grant!.photoIds ? `${data.grant!.photoIds.length} photos` : "all photos"}`}
                  />
                )}
                {data.gallery && (
                  <Link className="pbtn" href={`/g/${data.gallery.slug}`}>
                    Back to the gallery
                  </Link>
                )}
              </div>
            </>
          ) : data.order.status === "pending" ? (
            <>
              <h1>Confirming your payment…</h1>
              <p>This usually takes a few seconds. Refresh this page in a moment.</p>
              <meta httpEquiv="refresh" content="4" />
            </>
          ) : (
            <>
              <h1>This order isn&apos;t active</h1>
              <p>
                It was {data.order.status}. Contact {s.studioName} if that&apos;s unexpected.
              </p>
            </>
          )}
        </div>
      </main>
      <PublicFooter studio={studio} />
    </PublicShell>
  );
}
