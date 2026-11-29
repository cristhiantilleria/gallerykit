import "server-only";
import sharp, { type OverlayOptions } from "sharp";
import type { WatermarkStyle } from "../db/schema";

const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );

/** Stays legible on light and dark photos: white text with a soft dark outline. */
function textSvg(text: string, width: number, height: number, style: WatermarkStyle): Buffer {
  const alpha = Math.min(0.8, Math.max(0.1, style.opacity));
  const label = esc(text.slice(0, 60));
  const font = "DejaVu Sans, Helvetica Neue, Helvetica, Arial, sans-serif";
  const paint = `fill="rgba(255,255,255,${alpha})" stroke="rgba(0,0,0,${(alpha * 0.45).toFixed(2)})"`;
  if (style.position === "tiled") {
    const size = Math.max(14, Math.round(Math.min(width, height) / 14));
    const stepX = Math.round(size * Math.max(6, label.length * 0.75));
    const stepY = Math.round(size * 4.5);
    let rows = "";
    for (let y = -height; y < height * 2; y += stepY) {
      for (let x = -width; x < width * 2; x += stepX) {
        rows += `<text x="${x + ((y / stepY) % 2 ? stepX / 2 : 0)}" y="${y}">${label}</text>`;
      }
    }
    return Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><g font-family="${font}" font-size="${size}" font-weight="600" ${paint} stroke-width="${Math.max(1, size / 18)}" transform="rotate(-30 ${width / 2} ${height / 2})">${rows}</g></svg>`,
    );
  }
  const size =
    style.position === "center"
      ? Math.max(18, Math.round(width / Math.max(8, label.length * 0.62)))
      : Math.max(12, Math.round(Math.min(width, height) / 22));
  const x = style.position === "center" ? width / 2 : width - size * 0.8;
  const y = style.position === "center" ? height / 2 + size / 3 : height - size * 0.8;
  const anchor = style.position === "center" ? "middle" : "end";
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><text x="${x}" y="${y}" text-anchor="${anchor}" font-family="${font}" font-size="${size}" font-weight="600" ${paint} stroke-width="${Math.max(1, size / 18)}">${label}</text></svg>`,
  );
}

/** The logo scaled for the image, with its alpha multiplied by the chosen opacity. */
async function logoOverlay(
  logo: Buffer,
  width: number,
  height: number,
  style: WatermarkStyle,
): Promise<OverlayOptions> {
  const target = Math.round(Math.min(width, height) * (style.position === "center" ? 0.5 : 0.22));
  const alpha = Math.round(Math.min(0.8, Math.max(0.1, style.opacity)) * 255);
  const faded = await sharp(logo)
    .resize(target, target, { fit: "inside" })
    .ensureAlpha()
    .composite([
      {
        input: Buffer.from([255, 255, 255, alpha]),
        raw: { width: 1, height: 1, channels: 4 },
        tile: true,
        blend: "dest-in",
      },
    ])
    .png()
    .toBuffer();
  if (style.position === "tiled") return { input: faded, tile: true, blend: "over" };
  if (style.position === "center") return { input: faded, gravity: "centre" };
  const meta = await sharp(faded).metadata();
  const margin = Math.round(Math.min(width, height) * 0.03);
  return {
    input: faded,
    left: Math.max(0, width - (meta.width ?? 0) - margin),
    top: Math.max(0, height - (meta.height ?? 0) - margin),
  };
}

/** Overlay to composite onto an already-resized preview of the given size. */
export async function watermarkOverlay(
  width: number,
  height: number,
  style: WatermarkStyle,
  studioName: string,
  logo: Buffer | null,
): Promise<OverlayOptions> {
  if (style.useLogo && logo) return logoOverlay(logo, width, height, style);
  return {
    input: textSvg(style.text?.trim() || studioName, width, height, style),
    top: 0,
    left: 0,
  };
}
