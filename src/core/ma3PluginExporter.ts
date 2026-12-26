import { SONG_SEQUENCE_VARIABLE, SONG_TIMECODE_VARIABLE, songMacroName, timecodeSlotOf } from './ma3SongMacro';
import { CompiledShow } from '../types/cueforge';
import {
  ALL_MARKER_CATEGORIES,
  getCategoryAppearanceSpecs,
} from './ma3AppearanceAndMarkers';
import {
  cleanExportTitle,
  computeTimecodeShowDurationSeconds,
  escapeXml,
  formatMa3Seconds,
  getMa3FrameReadout,
  getMa3TimecodeFileName,
  MA3_REALTIME_CMD_ATTRS,
  resolveMa3DataPoolName,
  resolveMa3SequenceName,
  resolveMa3TimecodeName,
} from './ma3Exporter';
import { sectionAt, sectionColor, type SongSection } from './sectionColors';
import { MA3_PLUGIN_TEMPLATE } from './ma3PluginTemplate.lua';
import { validateCompiledShow } from './validator';

export interface Ma3PluginOptions {
  includeCueAppearances?: boolean;
  /** Import the Timecode show; off builds only the Sequence (default: true). */
  includeTimecode?: boolean;
  baseAppearancePoolId?: number;
  /** Song sections: each cue gets the Appearance of the section it falls in (else its category's). */
  sections?: readonly SongSection[];
}

export interface Ma3PluginBundle {
  pluginName: string;
  /** Plugin library XML (`gma3_library/datapools/plugins/<fileBase>.xml`) */
  pluginXml: string;
  /** Plugin Lua component (`gma3_library/datapools/plugins/<fileBase>.lua`) */
  pluginLua: string;
  fileBase: string;
}

type LuaValue = string | number | boolean | LuaValue[] | { [key: string]: LuaValue };

/** Lua string literal with every special character escaped. */
export function toLuaString(str: string): string {
  let out = '"';
  for (const ch of str) {
    const code = ch.codePointAt(0)!;
    if (ch === '\\') out += '\\\\';
    else if (ch === '"') out += '\\"';
    else if (ch === '\n') out += '\\n';
    else if (ch === '\r') out += '\\r';
    else if (ch === '\t') out += '\\t';
    else if (code < 0x20 || code === 0x7f) out += `\\${code}`;
    else out += ch;
  }
  return out + '"';
}

function toLua(value: LuaValue, indent = ''): string {
  if (typeof value === 'string') return toLuaString(value);
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error(`Cannot write non-finite number to Lua: ${value}`);
    return String(value);
  }
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  const inner = indent + '  ';
  if (Array.isArray(value)) {
    if (value.length === 0) return '{}';
    return `{\n${value.map((v) => inner + toLua(v, inner)).join(',\n')}\n${indent}}`;
  }
  const entries = Object.entries(value);
  if (entries.length === 0) return '{}';
  return `{\n${entries
    .map(([k, v]) => {
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(k)) throw new Error(`Invalid Lua key: ${k}`);
      return `${inner}${k} = ${toLua(v, inner)}`;
    })
    .join(',\n')}\n${indent}}`;
}

/**
 * Builds a grandMA3 2.5 Lua plugin that creates the show inside the console and decides
 * at run time where to put it (free slot, overwrite or a chosen number), reusing existing
 * CueForge Appearances. The plugin can be imported into any Plugin pool slot.
 */
export function buildMa3BuildPlugin(
  show: CompiledShow,
  options: Ma3PluginOptions = {}
): Ma3PluginBundle {
  const validation = validateCompiledShow(show);
  if (!validation.isValid) {
    throw new Error(`Export validation failed: ${validation.errors.join(' | ')}`);
  }

  const { config, cues, events } = show;
  const includeAppearances = options.includeCueAppearances ?? true;
  const baseAppearancePoolId = options.baseAppearancePoolId ?? 101;
  const specs = getCategoryAppearanceSpecs(baseAppearancePoolId);
  const title = config.songTitle.trim() || resolveMa3SequenceName(config);
  const fileBase = `CueForge_${cleanExportTitle(config) || 'Show'}`;
  const pluginName = `CueForge ${title}`.slice(0, 60);

  const sections = options.sections ?? [];
  const cueSection = cues.map((_, i) => sectionAt(sections, events[i].timing.rawAudioSeconds)?.label);
  const sectionLabels = [...new Set(cueSection.filter((l): l is string => !!l))];
  const data: LuaValue = {
    title,
    dataPool: resolveMa3DataPoolName(config),
    token: events[0]?.token ?? 'Goto',
    realtimeCmdAttrs: MA3_REALTIME_CMD_ATTRS,
    cueCount: cues.length,
    eventCount: events.filter((e) => e.inTimecode).length,
    sequence: { preferredNo: config.sequenceId, name: resolveMa3SequenceName(config) },
    timecode: {
      preferredNo: config.timecodeId,
      name: resolveMa3TimecodeName(config),
      duration: formatMa3Seconds(computeTimecodeShowDurationSeconds(show)),
      frameReadout: getMa3FrameReadout(config),
      shippedFileName: getMa3TimecodeFileName(config),
      generatedFileName: `CueForge_${cleanExportTitle(config) || 'Show'}_build.xml`,
    },
    includeAppearances,
    includeTimecode: options.includeTimecode ?? true,
    timecodeSlot: timecodeSlotOf(config),
    songMacro: {
      preferredNo: config.macroId,
      name: songMacroName(config),
      seqVar: SONG_SEQUENCE_VARIABLE,
      tcVar: SONG_TIMECODE_VARIABLE,
    },
    appearanceBaseNo: baseAppearancePoolId,
    appearances: [
      ...ALL_MARKER_CATEGORIES.map((category) => {
        const s = specs[category];
        return { key: category, name: s.name, color: s.ma3ColorRgba, r: s.rgb.r, g: s.rgb.g, b: s.rgb.b };
      }),
      ...sectionLabels.map((label) => {
        const { r, g, b } = hexToRgb(sectionColor(label));
        return { key: `section:${label}`, name: `CF_${label}`, color: `${(r / 255).toFixed(3)},${(g / 255).toFixed(3)},${(b / 255).toFixed(3)},1.000`, r, g, b };
      }),
    ],
    cues: cues.map((cue, i) => ({
      no: cue.cueNumber,
      name: cue.name,
      category: cue.category,
      trig: cue.trigType,
      trigTime: cue.trigTimeSeconds !== undefined ? `${cue.trigTimeSeconds}` : '',
      inTimecode: events[i].inTimecode,
      fade: cue.cueFadeOut !== undefined ? `${cue.cueFadeIn}/${cue.cueFadeOut}` : `${cue.cueFadeIn}`,
      delay: `${cue.cueDelay}`,
      note: cue.note ?? '',
      appearance: cueSection[i] ? `section:${cueSection[i]}` : cue.category,
      time: formatMa3Seconds(events[i].timing.absoluteSeconds),
    })),
  };

  const pluginLua = MA3_PLUGIN_TEMPLATE.replace('__CUEFORGE_DATA__', () => toLua(data));

  const pluginXml = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<GMA3 DataVersion="2.5.1.0">`,
    `    <UserPlugin Name="${escapeXml(pluginName)}" Version="1.0.0.0">`,
    `        <ComponentLua Name="${escapeXml(pluginName)}" FileName="${escapeXml(fileBase)}.lua" />`,
    `    </UserPlugin>`,
    `</GMA3>`,
  ].join('\n');

  return { pluginName, pluginXml, pluginLua, fileBase };
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const n = parseInt(hex.replace('#', ''), 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}
