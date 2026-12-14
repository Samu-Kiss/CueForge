import { describe, expect, it } from 'vitest';
import { CATEGORY_COLORS } from '../categoryColors';
import { getCategoryAppearanceSpecs } from '../../core/ma3AppearanceAndMarkers';
import { STEM_COLORS } from '../../core/stemManager';

const saturation = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  return max === min ? 0 : (max - min) / (1 - Math.abs(2 * l - 1));
};

describe('colours', () => {
  it('uses the same marker colours in the app and in the grandMA3 appearances', () => {
    const specs = getCategoryAppearanceSpecs();
    for (const [category, hex] of Object.entries(CATEGORY_COLORS)) {
      expect(specs[category as keyof typeof specs].hexColor).toBe(hex);
    }
  });

  it('keeps stem waveforms muted so markers stand out', () => {
    const quietest = Math.min(...Object.values(CATEGORY_COLORS).map(saturation));
    for (const hex of Object.values(STEM_COLORS)) {
      expect(saturation(hex)).toBeLessThan(0.25);
      expect(saturation(hex)).toBeLessThan(quietest / 2);
    }
  });
});
