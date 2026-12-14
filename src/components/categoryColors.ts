import { MarkerCategory } from '../types/cueforge';

/**
 * Marker colours on the timeline and in the cue list. They match the grandMA3 appearances
 * that the export creates (see ma3AppearanceAndMarkers.ts), and stay clear of the amber
 * accent and of the neutral waveform tints.
 */
export const CATEGORY_COLORS: Record<MarkerCategory, string> = {
  Structure: '#7aa7ff',
  Hit: '#ff8a4c',
  Effect: '#b48cff',
  Note: '#4cc9a0',
  Custom: '#f06aa8',
};
