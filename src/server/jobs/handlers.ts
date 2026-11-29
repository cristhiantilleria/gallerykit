import "server-only";
import { renderTemplate, sendEmail } from "@/integrations/email";
import { markPhotoFailed, processPhoto, watermarkPhoto } from "../media/process";
import { watermarkGallery } from "../services/galleries";
import { buildArchivePart, markArchivePartFailed } from "../services/downloads";
import { getSettings } from "../settings";
import { runCleanup } from "./cleanup";

type Handler = {
  run: (payload: Record<string, unknown>) => Promise<unknown>;
  /** Called once a job is dead-lettered, to surface the failure where the photographer looks. */
  onDead?: (payload: Record<string, unknown>, error: string) => Promise<void>;
};

export const handlers: Record<string, Handler> = {
  "photo.process": {
    run: (p) => processPhoto(String(p.photoId)),
    onDead: (p, error) => markPhotoFailed(String(p.photoId), `Processing failed: ${error}`),
  },
  "photo.watermark": {
    run: (p) => watermarkPhoto(String(p.photoId)),
  },
  "gallery.watermark": {
    run: (p) => watermarkGallery(String(p.galleryId)),
  },
  "archive.part": {
    run: (p) => buildArchivePart(String(p.archiveId), Number(p.partNumber)),
    onDead: (p) => markArchivePartFailed(String(p.archiveId), Number(p.partNumber)),
  },
  "email.send": {
    run: async (p) => {
      const settings = await getSettings();
      const msg = renderTemplate(
        String(p.template),
        (p.data ?? {}) as Record<string, unknown>,
        settings.studioName,
      );
      return sendEmail({ to: String(p.to), ...msg });
    },
  },
  "maintenance.cleanup": { run: () => runCleanup() },
};
