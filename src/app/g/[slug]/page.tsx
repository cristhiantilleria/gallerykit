import "@/ui/public/public.css";
import type { Metadata } from "next";
import { getGalleryBySlug } from "@/server/services/galleries";
import { socialImageUrl } from "@/server/media/urls";
import { viewGallery } from "@/server/services/viewing";
import { AppError } from "@/server/errors";
import { getSettings } from "@/server/settings";
import { THEMES, THEME_IDS, type ThemeId } from "@/shared/themes";
import { PublicFooter, PublicNav, PublicShell, type Studio } from "@/ui/public/brand";
import { GalleryView } from "@/ui/public/gallery-view";
import { UnlockForm } from "@/ui/public/unlock-form";
import { galleryActor } from "@/web/actor";

type Params = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params;
  const [gallery, s] = await Promise.all([getGalleryBySlug(slug), getSettings()]);
  const icons = s.faviconAssetId ? [{ url: `/brand/${s.faviconAssetId}` }] : undefined;
  if (!gallery) return { title: s.studioName, icons };
  // Only public galleries reveal their title and cover to link previews.
  if (gallery.visibility !== "public" || gallery.status !== "published")
    return { title: s.studioName, icons, robots: { index: false, follow: false } };
  // Never share an unwatermarked image in link previews of a watermarked gallery.
  const image =
    gallery.coverPhotoId && !gallery.watermark ? await socialImageUrl(gallery.coverPhotoId) : null;
  return {
    title: `${gallery.title} — ${s.studioName}`,
    icons,
    robots: { index: false, follow: false },
    openGraph: {
      title: gallery.title,
      siteName: s.studioName,
      images: image ? [image] : undefined,
    },
  };
}

function studioOf(s: Awaited<ReturnType<typeof getSettings>>): Studio {
  return {
    name: s.studioName,
    websiteUrl: s.websiteUrl,
    websiteLabel: s.websiteLinkLabel,
    logoAssetId: s.logoAssetId,
    showCredit: s.showCredit,
    brand: s.brandTokens,
  };
}

export default async function GalleryPage({ params }: Params) {
  const { slug } = await params;
  const [gallery, settings] = await Promise.all([getGalleryBySlug(slug), getSettings()]);
  const studio = studioOf(settings);
  const unavailable = (
    <PublicShell theme={settings.defaultTheme} studio={studio}>
      <PublicNav studio={studio} />
      <main id="content" className="pub-center">
        <div>
          <h1>This gallery isn&apos;t available</h1>
          <p>
            The link may have expired or been turned off. Open the latest link {settings.studioName}{" "}
            sent you, or ask for a new one.
          </p>
        </div>
      </main>
    </PublicShell>
  );
  if (!gallery) return unavailable;
  const actor = await galleryActor(gallery.id);
  if (actor.kind === "visitor" && !actor.unlocked) {
    return (
      <PublicShell theme={gallery.theme} studio={studio}>
        <PublicNav studio={studio} />
        <main id="content" className="pub-center">
          <div>
            <h1>{gallery.title}</h1>
            <p>
              {actor.grant.type === "proofing"
                ? "Enter the PIN your photographer gave you."
                : "This gallery is password protected."}
            </p>
            <UnlockForm
              galleryId={gallery.id}
              slug={gallery.slug}
              pin={actor.grant.type === "proofing"}
            />
          </div>
        </main>
      </PublicShell>
    );
  }
  let view;
  try {
    view = await viewGallery(actor, slug);
  } catch (e) {
    if (e instanceof AppError && e.code === "not_found") return unavailable;
    throw e;
  }
  const theme: ThemeId = (THEME_IDS as readonly string[]).includes(view.gallery.theme)
    ? (view.gallery.theme as ThemeId)
    : "monograph";
  const layout = THEMES[theme].layouts.includes(view.gallery.themeOptions.layout ?? "")
    ? view.gallery.themeOptions.layout!
    : THEMES[theme].layouts[0]!;
  const cover = view.photos.find((p) => p.id === view.gallery.coverPhotoId) ?? view.photos[0];
  return (
    <PublicShell theme={theme} studio={studio}>
      {actor.kind === "admin" && (
        <div className="pnote" style={{ background: "var(--color-photo-matte)" }}>
          You&apos;re previewing as the photographer. Hidden and private photos aren&apos;t shown
          here; clients see what their link allows.
        </div>
      )}
      <PublicNav studio={studio} />
      <section className="cover">
        <div className="cover-text">
          {(view.gallery.eventDate || view.gallery.subtitle) && (
            <p className="cover-sub">
              {[view.gallery.subtitle, view.gallery.eventDate].filter(Boolean).join(" · ")}
            </p>
          )}
          <h1 className="cover-title">{view.gallery.title}</h1>
          {view.gallery.description && <p className="cover-desc">{view.gallery.description}</p>}
          {view.proofing && (
            <p className="cover-desc">
              Welcome, {view.proofing.clientName}. Tap the heart on the photos you love, then send
              your picks.
            </p>
          )}
        </div>
        {cover?.image && (
          <div className="cover-img">
            <img
              src={cover.image.src}
              srcSet={cover.image.srcSet}
              sizes="(min-width: 900px) 60vw, 100vw"
              alt={cover.alt ?? `${view.gallery.title}, cover photo`}
              fetchPriority="high"
            />
          </div>
        )}
      </section>
      <GalleryView view={view} layout={layout} />
      <PublicFooter studio={studio} />
    </PublicShell>
  );
}
