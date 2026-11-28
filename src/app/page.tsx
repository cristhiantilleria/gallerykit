import "@/ui/public/public.css";
import { getSettings } from "@/server/settings";
import { PublicFooter, PublicNav, PublicShell } from "@/ui/public/brand";
import { LinkPaste } from "@/ui/public/link-paste";

export async function generateMetadata() {
  const s = await getSettings();
  return {
    title: `${s.studioName} — Client galleries`,
    icons: s.faviconAssetId ? [{ url: `/brand/${s.faviconAssetId}` }] : undefined,
  };
}

/** Gallery-only mode root: a branded landing, not a portfolio (PRODUCT.md § Modules). */
export default async function Home({ searchParams }: { searchParams: Promise<{ link?: string }> }) {
  const s = await getSettings();
  const invalid = (await searchParams).link === "invalid";
  const studio = {
    name: s.studioName,
    websiteUrl: s.websiteUrl,
    websiteLabel: s.websiteLinkLabel,
    logoAssetId: s.logoAssetId,
    showCredit: s.showCredit,
    brand: s.brandTokens,
  };
  return (
    <PublicShell theme={s.defaultTheme} studio={studio}>
      <PublicNav studio={studio} />
      <main id="content" className="pub-center">
        <div>
          <h1>Client galleries</h1>
          {invalid ? (
            <p role="alert">
              That link has expired or was turned off. Ask {s.studioName} for a new one.
            </p>
          ) : (
            <p>
              Open the link {s.studioName} sent you to see your photos. You can also paste it here.
            </p>
          )}
          <LinkPaste />
        </div>
      </main>
      <PublicFooter studio={studio} />
    </PublicShell>
  );
}
