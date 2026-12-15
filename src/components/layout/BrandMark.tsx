/**
 * The CueForge mark: a gel swatch, the coloured filter sheet every lighting designer
 * keeps a book of, with its rivet hole and the white strip where the number is printed.
 */
export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <svg className="brand-mark" width={size * 0.78} height={size} viewBox="0 0 22 28" role="img" aria-label="CueForge">
      <rect x="0.5" y="0.5" width="21" height="27" rx="3" fill="var(--gel)" />
      <circle cx="5.5" cy="5.5" r="2.2" fill="var(--ground)" />
      <rect x="3" y="20" width="16" height="4.5" rx="1" fill="var(--tape)" />
      <path d="M11 3.5 L17.5 17.5 H4.5 Z" fill="#ffffff" opacity="0.22" />
    </svg>
  );
}
