/** Browser-facing origin of the media bucket, for CSP img-src/connect-src. Pure; no secrets. */
export function storageOrigin(e: Record<string, string | undefined>): string | null {
  if ((e.STORAGE_DRIVER ?? "s3") === "local") return null;
  const region = e.S3_REGION ?? "auto";
  let endpoint: URL;
  try {
    endpoint = new URL(e.S3_ENDPOINT ?? `https://s3.${region}.amazonaws.com`);
  } catch {
    return null;
  }
  const pathStyle = e.S3_FORCE_PATH_STYLE === "true" || e.S3_FORCE_PATH_STYLE === "1";
  return pathStyle || !e.S3_BUCKET
    ? endpoint.origin
    : `${endpoint.protocol}//${e.S3_BUCKET}.${endpoint.host}`;
}
