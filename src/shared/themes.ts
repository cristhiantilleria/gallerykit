/** Theme catalogue shared by server validation and the UI (DESIGN.md § Public themes). */
export const THEME_IDS = ["monograph", "darkroom", "plain"] as const;
export type ThemeId = (typeof THEME_IDS)[number];

export const THEMES: Record<
  ThemeId,
  { name: string; description: string; layouts: readonly string[] }
> = {
  monograph: {
    name: "Monograph",
    description: "Editorial cover, serif titles, justified rows. Feels like a printed book.",
    layouts: ["rows", "grid"],
  },
  darkroom: {
    name: "Darkroom",
    description: "Near-black matte and full-bleed images. Immersive and cinematic.",
    layouts: ["grid", "sequence"],
  },
  plain: {
    name: "Plain",
    description: "White, quiet and centred. The interface almost disappears.",
    layouts: ["masonry", "grid"],
  },
};

export const FONT_PAIRINGS = {
  classic: { label: "Classic serif", display: "var(--font-serif)", text: "var(--font-sans)" },
  modern: { label: "Modern sans", display: "var(--font-sans)", text: "var(--font-sans)" },
  technical: { label: "Technical", display: "var(--font-sans)", text: "var(--font-mono)" },
} as const;
export type FontPairing = keyof typeof FONT_PAIRINGS;
