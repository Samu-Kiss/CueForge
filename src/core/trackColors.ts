const STEM_COLOR = { color: '#8c939bcc', played: '#d3d8dd' };
/**
 * A quiet colour per kind of track, so drums, bass, vocals and the rest are told apart at a glance.
 * Low saturation: cue and section colours stay the loud ones. By type, so older projects get it too.
 */
const TRACK_TINT: Record<string, { tint: string; wave: string; played: string }> = {
  drums: { tint: '#c49a6c', wave: '#a8927bcc', played: '#e6d3be' },
  bass: { tint: '#6f95c4', wave: '#8396adcc', played: '#cbd9ea' },
  vocals: { tint: '#7fb08f', wave: '#8aa394cc', played: '#cfe3d5' },
  other: { tint: '#a58cc4', wave: '#9a90a9cc', played: '#ddd3ea' },
  custom: { tint: '#9aa3ae', wave: STEM_COLOR.color, played: STEM_COLOR.played },
};
export const tintFor = (type: string) => Object.hasOwn(TRACK_TINT,type) ? TRACK_TINT[type] : TRACK_TINT.custom;
