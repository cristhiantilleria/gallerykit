import { notFound } from "next/navigation";
import { emailConfigured } from "@/integrations/email";
import { env } from "@/server/env";
import { AppError } from "@/server/errors";
import { isUuid } from "@/server/ids";
import { getGalleryForEditor, watermarkPending } from "@/server/services/galleries";
import { listSharing } from "@/server/services/sharing";
import { GalleryEditor } from "@/ui/admin/gallery-editor";
import { requireAdminPage } from "@/web/actor";

export const metadata = { title: "Gallery" };

export default async function GalleryPage({ params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminPage();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const data = await getGalleryForEditor(admin, id).catch((e) => {
    if (e instanceof AppError && e.code === "not_found") notFound();
    throw e;
  });
  const sharing = await listSharing(admin, id);
  const g = data.gallery;
  return (
    <GalleryEditor
      gallery={{
        id: g.id,
        slug: g.slug,
        title: g.title,
        subtitle: g.subtitle,
        description: g.description,
        eventDate: g.eventDate,
        status: g.status,
        visibility: g.visibility,
        theme: g.theme,
        themeOptions: g.themeOptions,
        downloadPolicy: g.downloadPolicy,
        watermark: g.watermark,
        expiresAt: g.expiresAt ? g.expiresAt.toISOString().slice(0, 10) : null,
        coverPhotoId: g.coverPhotoId,
      }}
      sections={data.sections.map((s) => ({ id: s.id, title: s.title }))}
      photos={data.photos}
      sharing={sharing}
      appUrl={env().APP_URL}
      emailEnabled={emailConfigured()}
      demo={env().DEMO_MODE}
      watermarkPending={g.watermark ? await watermarkPending(g.id) : 0}
    />
  );
}
