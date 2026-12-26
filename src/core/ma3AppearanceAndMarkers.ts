import {
  CompiledCue,
  CompiledShow,
  MarkerCategory,
  TimecodeTimestamp,
} from '../types/cueforge';
import {
  buildMa3MacroXml,
  buildSafetyGuardLua,
  escapeMa3CommandString,
  escapeXml,
  generateMa3ExportBundle,
  Ma3ExportBundle,
  Ma3MacroLine,
} from './ma3Exporter';
import { validateCompiledShow } from './validator';

/**
 * All supported CueForge marker categories in canonical order.
 */
export const ALL_MARKER_CATEGORIES: readonly MarkerCategory[] = [
  'Structure',
  'Hit',
  'Effect',
  'Note',
  'Custom',
] as const;

/**
 * Color and grandMA3 Appearance pool specification for a MarkerCategory.
 */
export interface Ma3CategoryAppearanceSpec {
  category: MarkerCategory;
  poolId: number;
  name: string;
  hexColor: string;
  rgb: { r: number; g: number; b: number };
  /** grandMA3 normalized RGBA string ("R,G,B,A" in 0..1 float format) */
  ma3ColorRgba: string;
}

/**
 * A visual marker entry on the grandMA3 Timecode `MarkerTrack` (`tg[1]`).
 * Note: This is strictly an operator visual guide on the Timecode timeline header
 * and NEVER replaces the mandatory `CmdSubTrack` GO event for each cue.
 */
export interface Ma3TimecodeMarkerEntry {
  markerIndex: number;
  sourceMarkerId: string;
  cueNumber: number;
  label: string;
  category: MarkerCategory;
  appearancePoolId: number;
  timing: TimecodeTimestamp;
}

/**
 * Configuration options for grandMA3 2.5.x Appearance & MarkerTrack generation.
 */
export interface Ma3ExtrasOptions {
  /** Starting Appearance Pool ID for the 5 marker categories (default: 101 -> 101..105) */
  baseAppearancePoolId?: number;
  /** Whether to generate Appearance pool objects and assign them to Sequence Cues (default: true) */
  includeCueAppearances?: boolean;
  /** Whether to populate the Timecode MarkerTrack with visual markers (default: true) */
  includeMarkerTrack?: boolean;
  /** Whether the macro imports the Timecode show; off builds only the Sequence (default: true) */
  includeTimecode?: boolean;
  /**
   * Optional category filter for visual MarkerTrack entries (defaults to all 5 categories).
   * Note: Sequence Cues and CmdSubTrack GO events ALWAYS include all exportable markers
   * regardless of this visual MarkerTrack filter.
   */
  markerTrackCategories?: MarkerCategory[];
}

export interface Ma3EnhancedExportBundle extends Ma3ExportBundle {
  appearances: Record<MarkerCategory, Ma3CategoryAppearanceSpec>;
  markerTrackEntries: Ma3TimecodeMarkerEntry[];
}

// Same colours as the app's CATEGORY_COLORS, so the console matches what you saw in CueForge.
const DEFAULT_CATEGORY_COLORS: Record<
  MarkerCategory,
  { hex: string; r: number; g: number; b: number }
> = {
  Structure: { hex: '#7aa7ff', r: 122, g: 167, b: 255 },
  Hit: { hex: '#ff8a4c', r: 255, g: 138, b: 76 },
  Effect: { hex: '#b48cff', r: 180, g: 140, b: 255 },
  Note: { hex: '#4cc9a0', r: 76, g: 201, b: 160 },
  Custom: { hex: '#f06aa8', r: 240, g: 106, b: 168 },
};

/**
 * Builds the 5 grandMA3 Appearance pool specifications starting at `baseAppearancePoolId`.
 * Throws if `baseAppearancePoolId` is not a positive integer.
 */
export function getCategoryAppearanceSpecs(
  baseAppearancePoolId: number = 101
): Record<MarkerCategory, Ma3CategoryAppearanceSpec> {
  if (
    !Number.isSafeInteger(baseAppearancePoolId) ||
    baseAppearancePoolId < 1 ||
    !Number.isSafeInteger(baseAppearancePoolId + ALL_MARKER_CATEGORIES.length - 1)
  ) {
    throw new Error(
      `baseAppearancePoolId must be a safe positive integer (>= 1), received: ${baseAppearancePoolId}`
    );
  }

  const result = {} as Record<MarkerCategory, Ma3CategoryAppearanceSpec>;

  ALL_MARKER_CATEGORIES.forEach((category, offset) => {
    const color = DEFAULT_CATEGORY_COLORS[category];
    const rNorm = (color.r / 255).toFixed(3);
    const gNorm = (color.g / 255).toFixed(3);
    const bNorm = (color.b / 255).toFixed(3);

    result[category] = {
      category,
      poolId: baseAppearancePoolId + offset,
      name: `CF_${category}`,
      hexColor: color.hex,
      rgb: { r: color.r, g: color.g, b: color.b },
      ma3ColorRgba: `${rNorm},${gNorm},${bNorm},1.000`,
    };
  });

  return result;
}

/**
 * Generates grandMA3 Macro lines that create color-coded Appearance pool objects
 * for each MarkerCategory and assign them to every Cue in the Sequence.
 */
export function generateAppearanceMacroLines(
  cues: CompiledCue[],
  sequenceId: number,
  allowOverwrite: boolean,
  baseAppearancePoolId: number = 101,
  startIndex: number = 1
): Ma3MacroLine[] {
  if (!Number.isSafeInteger(sequenceId) || sequenceId < 1) {
    throw new Error(`sequenceId must be a positive integer (>= 1), received: ${sequenceId}`);
  }
  if (!Number.isSafeInteger(startIndex) || startIndex < 1) {
    throw new Error(`startIndex must be a positive integer (>= 1), received: ${startIndex}`);
  }
  const specs = getCategoryAppearanceSpecs(baseAppearancePoolId);
  const storeFlag = allowOverwrite ? '/Overwrite' : '/NoConfirm';
  const lines: Ma3MacroLine[] = [];

  const pushLine = (command: string, note: string, wait: string = 'Follow') => {
    lines.push({
      index: startIndex + lines.length,
      command,
      wait,
      note,
    });
  };

  // 1. Create the 5 category Appearances in the grandMA3 Appearance Pool
  for (const category of ALL_MARKER_CATEGORIES) {
    const spec = specs[category];
    const escapedName = escapeMa3CommandString(spec.name);
    pushLine(
      `Store Appearance ${spec.poolId} "${escapedName}" ${storeFlag}`,
      `Create Appearance ${spec.poolId} for ${category} cues (${spec.hexColor})`
    );
    pushLine(
      `Set Appearance ${spec.poolId} Property "Color" "${spec.ma3ColorRgba}" "BackR" "${spec.rgb.r}" "BackG" "${spec.rgb.g}" "BackB" "${spec.rgb.b}" "BackAlpha" "255"`,
      `Set RGB color (${spec.rgb.r}, ${spec.rgb.g}, ${spec.rgb.b}) on Appearance ${spec.poolId}`
    );
  }

  // 2. Assign the matching category Appearance to each compiled Cue (1..N)
  for (const cue of cues) {
    const spec = specs[cue.category] ?? specs.Custom;
    pushLine(
      `Assign Appearance ${spec.poolId} At Sequence ${sequenceId} Cue ${cue.cueNumber}`,
      `Color-code Sequence ${sequenceId} Cue ${cue.cueNumber} ("${cue.name}") as ${cue.category} (Appearance ${spec.poolId})`
    );
  }

  return lines;
}

/**
 * Compiles visual `MarkerTrack` entries from a `CompiledShow`.
 * Preserves exact marker labels, categories, cue numbers, and frame-accurate timestamps.
 */
export function buildTimecodeMarkerTrackEntries(
  show: CompiledShow,
  options: Ma3ExtrasOptions = {}
): Ma3TimecodeMarkerEntry[] {
  const baseAppearancePoolId = options.baseAppearancePoolId ?? 101;
  const specs = getCategoryAppearanceSpecs(baseAppearancePoolId);
  const allowedCategories = options.markerTrackCategories
    ? new Set<MarkerCategory>(options.markerTrackCategories)
    : null;

  const entries: Ma3TimecodeMarkerEntry[] = [];

  for (let i = 0; i < show.cues.length; i++) {
    const cue = show.cues[i];
    const event = show.events[i];
    if (!cue || !event) continue;

    if (allowedCategories && !allowedCategories.has(cue.category)) {
      continue;
    }

    const spec = specs[cue.category] ?? specs.Custom;
    entries.push({
      markerIndex: entries.length + 1,
      sourceMarkerId: cue.sourceMarkerId,
      cueNumber: cue.cueNumber,
      label: cue.name,
      category: cue.category,
      appearancePoolId: spec.poolId,
      timing: event.timing,
    });
  }

  return entries;
}

/**
 * Generates an enhanced grandMA3 2.5.x Export Bundle that preserves the strict
 * `1 Confirmed Marker = 1 Cue = 1 Timecode Event` invariant while optionally adding
 * color-coded Appearance pool objects and Cue Appearance assignments.
 *
 * `markerTrackEntries` are still computed for the UI, but they are not written to the
 * grandMA3 Timecode yet: the MarkerTrack event format has not been verified on a console,
 * and the Lua route that wrote them failed on grandMA3 onPC 2.5.1.
 */
export function generateEnhancedMa3ExportBundle(
  show: CompiledShow,
  options: Ma3ExtrasOptions = {}
): Ma3EnhancedExportBundle {
  const validation = validateCompiledShow(show);
  if (!validation.isValid) {
    throw new Error(`Export validation failed: ${validation.errors.join(' | ')}`);
  }

  const baseAppearancePoolId = options.baseAppearancePoolId ?? 101;
  const includeCueAppearances = options.includeCueAppearances ?? true;
  const includeTimecode = options.includeTimecode ?? true;
  const includeMarkerTrack = includeTimecode && (options.includeMarkerTrack ?? true);

  const appearances = getCategoryAppearanceSpecs(baseAppearancePoolId);
  const markerTrackEntries = includeMarkerTrack
    ? buildTimecodeMarkerTrackEntries(show, options)
    : [];

  // Start from the validated core export bundle
  const coreBundle = generateMa3ExportBundle(show, { includeTimecode });
  const combinedMacroLines: Ma3MacroLine[] = coreBundle.macroLines.map((line, idx) => ({
    ...line,
    index: idx + 1,
  }));

  if (includeCueAppearances) {
    const endAppearancePoolId = baseAppearancePoolId + ALL_MARKER_CATEGORIES.length - 1;
    // Extend initial safety guard (or overwrite cleanup) to cover Appearance pool slots
    if (!show.config.allowOverwriteExistingObjects && combinedMacroLines.length > 0) {
      const seqId = show.config.sequenceId;
      const tcId = show.config.timecodeId;
      const appChecks = ALL_MARKER_CATEGORIES.map(
        (_, offset) => `GetObject('Appearance ${baseAppearancePoolId + offset}')`
      );
      const pools = includeTimecode ? `Sequence ${seqId}, Timecode ${tcId},` : `Sequence ${seqId}`;
      const safeGuardLua = buildSafetyGuardLua(
        show.config,
        [`dp.sequences[${seqId}]`, ...(includeTimecode ? [`dp.timecodes[${tcId}]`] : []), ...appChecks],
        `${pools} or Appearance ${baseAppearancePoolId}-${endAppearancePoolId}`
      );
      combinedMacroLines[0] = {
        index: 1,
        command: `Lua "${safeGuardLua}"`,
        wait: '0.05',
        note: `Abort macro safely if ${pools} or Appearance (${baseAppearancePoolId}-${endAppearancePoolId}) pool object already exists (Overwrite not authorized)`,
      };
    }

    const appearanceLines = generateAppearanceMacroLines(
      show.cues,
      show.config.sequenceId,
      show.config.allowOverwriteExistingObjects,
      baseAppearancePoolId,
      combinedMacroLines.length + 1
    );
    combinedMacroLines.push(...appearanceLines);
  }

  const { cues, events } = show;
  const macroXml = buildMa3MacroXml(
    coreBundle.macroName,
    combinedMacroLines,
    cues.length,
    events.length
  );

  const macroCommandText = combinedMacroLines
    .map((l) => `# [${l.index}] ${l.note ?? ''}\n${l.command}`)
    .join('\n\n');

  return {
    macroName: coreBundle.macroName,
    macroLines: combinedMacroLines,
    macroXml,
    macroCommandText,
    timecodeXml: coreBundle.timecodeXml,
    timecodeFileName: coreBundle.timecodeFileName,
    songMacroXml: coreBundle.songMacroXml,
    songMacroFileName: coreBundle.songMacroFileName,
    appearances,
    markerTrackEntries,
  };
}

/**
 * Builds the Appearance library XML in the grandMA3 2.5 format
 * (bare `<Appearance>` elements under `<GMA3>`, stored in `gma3_library/appearances/`).
 */
export function buildMa3AppearancesXml(
  appearances: Record<MarkerCategory, Ma3CategoryAppearanceSpec>
): string {
  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<GMA3 DataVersion="2.5.1.0">`,
    `    <!-- Generated by CueForge for grandMA3 2.5.x -->`,
    ...ALL_MARKER_CATEGORIES.map((category) => {
      const app = appearances[category];
      return `    <Appearance Name="${escapeXml(app.name)}" Color="${app.ma3ColorRgba}" BackR="${app.rgb.r}" BackG="${app.rgb.g}" BackB="${app.rgb.b}" BackAlpha="255" />`;
    }),
    `</GMA3>`,
  ].join('\n');
}
