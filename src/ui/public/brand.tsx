import type { CSSProperties, ReactNode } from "react";

export type Studio = {
  name: string;
  websiteUrl: string | null;
  websiteLabel: string | null;
  logoAssetId: string | null;
  showCredit: boolean;
  brand: { accent?: string; fontPairing?: string };
};

/** Applies a theme plus the photographer's validated brand overrides (DESIGN.md § Token architecture). */
export function PublicShell({
  theme,
  studio,
  children,
}: {
  theme: string;
  studio: Studio;
  children: ReactNode;
}) {
  const style: CSSProperties = {};
  // Accent was validated for white text on save; darkroom keeps its light accent for contrast.
  if (studio.brand.accent && theme !== "darkroom")
    Object.assign(style, { "--color-accent": studio.brand.accent, "--color-on-accent": "#ffffff" });
  return (
    <div
      className="pub"
      data-theme={theme}
      data-fonts={studio.brand.fontPairing || undefined}
      style={style}
    >
      <a className="skip-link" href="#content">
        Skip to photos
      </a>
      {children}
    </div>
  );
}

export function PublicNav({ studio, children }: { studio: Studio; children?: ReactNode }) {
  return (
    <header className="pub-nav">
      <span className="pub-nav-brand">
        {studio.logoAssetId ? (
          <img src={`/brand/${studio.logoAssetId}`} alt={studio.name} />
        ) : (
          <span>{studio.name}</span>
        )}
      </span>
      <nav className="pub-nav-end" aria-label="Studio">
        {children}
        {studio.websiteUrl && (
          <a href={studio.websiteUrl}>
            {studio.websiteLabel ||
              `Back to ${new URL(studio.websiteUrl).hostname.replace(/^www\./, "")}`}
          </a>
        )}
      </nav>
    </header>
  );
}

export function PublicFooter({ studio }: { studio: Studio }) {
  return (
    <footer className="pub-footer">
      <span>
        © {new Date().getFullYear()} {studio.name}. All photographs are copyrighted.
      </span>
      {studio.showCredit && <span>Made with GalleryKit</span>}
    </footer>
  );
}
