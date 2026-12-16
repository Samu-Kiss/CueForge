/** CueForge mark: a white playhead whose cue flag is made of falling waveform bars. */
export function BrandMark({ size = 26 }: { size?: number }) {
  return (
    <svg className="brand-mark" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <rect width="64" height="64" rx="15" fill="#22262b" />
      <rect x="0.5" y="0.5" width="63" height="63" rx="14.5" fill="none" stroke="rgba(255,255,255,.14)" />
      <rect x="17" y="12" width="4.5" height="40" rx="2.25" fill="#f2f4f6" />
      {[30, 26, 22, 18].map((h, i) => (
        <rect key={h} x={24 + i * 6} y="14" width="4" height={h * 0.62} rx="2" fill="var(--accent, #4cc2ff)" />
      ))}
    </svg>
  );
}
