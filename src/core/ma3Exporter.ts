import { CompiledShow, ExportConfiguration } from '../types/cueforge';
import { validateCompiledShow } from './validator';
import { buildSongMacroLines, buildSongMacroXml, songMacroFileName, songMacroName, songMacroNo, timecodeSlotOf } from './ma3SongMacro';

export interface Ma3MacroLine {
  index: number;
  command: string;
  wait: 'Follow' | 'Go' | string;
  note?: string;
}

export interface Ma3ExportBundle {
  macroName: string;
  macroLines: Ma3MacroLine[];
  macroXml: string;
  macroCommandText: string;
  timecodeXml: string;
  /** File name the macro imports the Timecode XML from (gma3_library/datapools/timecodes/). */
  timecodeFileName: string;
  /** The song macro (gma3_library/datapools/macros/), imported by the build macro. */
  songMacroXml: string;
  songMacroFileName: string;
}

/**
 * Escapes strings for XML attribute / text usage.
 */
export function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Escapes double quotes and backslashes for grandMA3 command line string literals.
 */
export function escapeMa3CommandString(str: string): string {
  return str.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

/**
 * Escapes single quotes and backslashes for inline Lua strings inside a grandMA3 `Lua "..."` call.
 */
export function escapeLuaSingleQuotedString(str: string): string {
  return str
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/"/g, '\\"');
}

/**
 * Characters grandMA3 2.5 strips from object names (seen on import of MacroLine names).
 */
export function sanitizeMa3Name(str: string): string {
  return str.replace(/[",.]/g, '').replace(/\s+/g, ' ').trim();
}

/** Sequence name as stored in grandMA3 (falls back to song title, then "Sequence N"). */
export function resolveMa3SequenceName(config: ExportConfiguration): string {
  return config.sequenceName.trim() || config.songTitle.trim() || `Sequence ${config.sequenceId}`;
}

/** Timecode name as stored in grandMA3 (falls back to song title, then "Timecode N"). */
export function resolveMa3TimecodeName(config: ExportConfiguration): string {
  return config.timecodeName.trim() || config.songTitle.trim() || `Timecode ${config.timecodeId}`;
}

/** DataPool that holds the target Sequence (default "Default"). */
export function resolveMa3DataPoolName(config: ExportConfiguration): string {
  return config.ma3DataPoolName?.trim() || 'Default';
}

/** File-system-safe song title used in export file names. */
export function cleanExportTitle(config: ExportConfiguration): string {
  return config.songTitle.replace(/[^a-zA-Z0-9_-]/g, '_');
}

/**
 * File name of the Timecode XML. The build macro imports this file from the selected
 * drive's `gma3_library/datapools/timecodes/` folder, so the name must match on disk.
 */
export function getMa3TimecodeFileName(config: ExportConfiguration): string {
  return `Timecode_${config.timecodeId}_${cleanExportTitle(config)}.xml`;
}

/** grandMA3 seconds notation used in Timecode XML (`Time="8.500"`). */
export function formatMa3Seconds(seconds: number): string {
  return Math.max(0, seconds).toFixed(3);
}

const FRAME_READOUT_BY_RATE: Record<number, string> = {
  24: '24 fps',
  25: '25 fps',
  29.97: '29.97 fps',
  30: '30 fps',
};

/** Value for the Timecode `FrameReadout` property. */
export function getMa3FrameReadout(config: ExportConfiguration): string {
  return FRAME_READOUT_BY_RATE[config.frameRate] || '30 fps';
}

/** Total Timecode show length: song end, or last event + 5 s, whichever is later. */
export function computeTimecodeShowDurationSeconds(show: CompiledShow): number {
  const { config, events } = show;
  const lastEventAbsSeconds =
    events.length > 0
      ? events[events.length - 1].timing.absoluteSeconds
      : config.songDurationSeconds;
  return Math.max(
    config.timecodeOffsetSeconds + config.songDurationSeconds,
    lastEventAbsSeconds + 5
  );
}

/**
 * Attributes of the `<RealtimeCmd>` child that grandMA3 2.5.1 writes for every timecode CmdEvent.
 * MA3 reads the event's token from `ExecToken` here; a `Token="..."` attribute on the CmdEvent is
 * ignored on import (the event silently falls back to Go+). Copied from a native onPC 2.5.1.1 export.
 */
export const MA3_REALTIME_CMD_ATTRS =
  'Type="Key" Source="Original" UserProfile="0" Environment="0" User="0" Status="On" IsRealtime="0" IsXFade="0" IgnoreFollow="0" IgnoreCommand="0" Assert="0" IgnoreNetwork="0" FromTriggerNode="0" IgnoreExecTime="0" IssuedByTimecode="0" IgnoreExecXFade="0" IsExecXFade="0"';

/**
 * The cue an imported timecode event points at, as grandMA3 2.5.1 writes it in
 * `RealtimeCmd ValCueDestination`: "<DataPool no - 1>.6.<Sequence no - 1>.<Cue no * 1000>"
 * (6 is the Sequences pool inside a DataPool). On import grandMA3 resolves the cue only from this
 * address: the `CueDestination` name alone leaves the event without a cue (verified on onPC 2.5.1).
 */
export function ma3CueDestinationAddress(dataPoolNo: number, sequenceNo: number, cueNo: number): string {
  return `${dataPoolNo - 1}.6.${sequenceNo - 1}.${Math.round(cueNo * 1000)}`;
}

/** One timecode CmdEvent in the native grandMA3 2.5.1 layout (Name + RealtimeCmd ExecToken). */
export function buildMa3CmdEventLines(token: string, timeSeconds: string, cueDestination: string, cueAddress?: string): string[] {
  const indent = '                        ';
  const val = cueAddress ? ` ValCueDestination="${escapeXml(cueAddress)}"` : '';
  return [
    `${indent}<CmdEvent Name="${escapeXml(token)}" Time="${timeSeconds}" CueDestination="${escapeXml(cueDestination)}">`,
    `${indent}    <RealtimeCmd ${MA3_REALTIME_CMD_ATTRS} ExecToken="${escapeXml(token)}"${val}/>`,
    `${indent}</CmdEvent>`,
  ];
}

/**
 * Builds the grandMA3 2.5 Timecode show XML in the format verified on grandMA3 onPC 2.5.1:
 * times in seconds, one `CmdEvent` per cue with `CueDestination` (cue name) and the token in a
 * `RealtimeCmd ExecToken` child (the native layout; a `Token` attribute is ignored by MA3),
 * and a Track whose `Target` is the full Sequence path in the configured DataPool.
 * Each event also carries the cue's address (`ValCueDestination`), which is what grandMA3 resolves
 * on import. The address needs the DataPool number, which this file only knows for "Default"
 * (DataPool 1); the build plugin writes its own XML with the real numbers.
 */
export function buildMa3TimecodeXml(show: CompiledShow): string {
  const { config, events, cues } = show;
  const dataPoolNo = resolveMa3DataPoolName(config).toLowerCase() === 'default' ? 1 : null;
  const seqName = resolveMa3SequenceName(config);
  const tcName = resolveMa3TimecodeName(config);
  const target = `ShowData.DataPools.${resolveMa3DataPoolName(config)}.Sequences.${seqName}`;
  const duration = formatMa3Seconds(computeTimecodeShowDurationSeconds(show));

  // Cues that start by Time or Follow have no event: the cue before them sets them off.
  const cmdEvents = events.flatMap((ev, i) => !ev.inTimecode ? [] : buildMa3CmdEventLines(
    ev.token,
    formatMa3Seconds(ev.timing.absoluteSeconds),
    ev.cueDestinationName,
    dataPoolNo && cues[i] ? ma3CueDestinationAddress(dataPoolNo, config.sequenceId, cues[i].cueNumber) : undefined
  ));

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<GMA3 DataVersion="2.5.1.0">`,
    `    <!-- Generated by CueForge for grandMA3 2.5.x -->`,
    `    <Timecode Name="${escapeXml(tcName)}" Duration="${duration}" TCSlot="0" AutoStop="No" SwitchOff="Keep Playbacks" Goto="as Go" AssertPrevEvents="No" FrameReadout="${escapeXml(getMa3FrameReadout(config))}">`,
    `        <TrackGroup Name="${escapeXml(seqName)}">`,
    `            <MarkerTrack Name="Marker" />`,
    `            <Track Name="${escapeXml(seqName)}" Target="${escapeXml(target)}">`,
    `                <TimeRange Duration="To End">`,
    `                    <CmdSubTrack>`,
    ...cmdEvents,
    `                    </CmdSubTrack>`,
    `                </TimeRange>`,
    `            </Track>`,
    `        </TrackGroup>`,
    `    </Timecode>`,
    `</GMA3>`,
  ].join('\n');
}

/** Renders macro lines as grandMA3 2.5 Macro XML. */
export function buildMa3MacroXml(
  macroName: string,
  macroLines: Ma3MacroLine[],
  cueCount: number,
  eventCount: number
): string {
  const xmlMacroLines = macroLines.map((line) => {
    const name = sanitizeMa3Name(line.note || `Step ${line.index}`);
    return `        <MacroLine Name="${escapeXml(name)}" Command="${escapeXml(line.command)}" Wait="${escapeXml(line.wait)}" />`;
  });
  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<GMA3 DataVersion="2.5.1.0">`,
    `    <!-- Generated by CueForge for grandMA3 2.5.x -->`,
    `    <!-- Invariant: ${cueCount} Markers = ${cueCount} Cues = ${eventCount} Timecode Events -->`,
    `    <Macro Name="${escapeXml(macroName)}">`,
    ...xmlMacroLines,
    `    </Macro>`,
    `</GMA3>`,
  ].join('\n');
}

/** Macro name, also used by the safety guard to switch the running macro off. */
export function getMa3MacroName(config: ExportConfiguration): string {
  return `CF_${cleanExportTitle(config) || 'Show'}_Build`;
}

/**
 * Lua safety guard: stops the build macro (by name, so it works from any Macro slot)
 * when any of the given pool objects already exists.
 */
export function buildSafetyGuardLua(
  config: ExportConfiguration,
  existenceChecks: string[],
  description: string
): string {
  const macroName = getMa3MacroName(config);
  return [
    `local dp = DataPool()`,
    `if ${existenceChecks.join(' or ')} then`,
    `  Confirm('CueForge Safety Stop', '${description} already exists. Enable Overwrite in CueForge or choose unused Pool IDs.')`,
    // string.char(34) is a double quote: avoids nesting quotes inside the `Lua "..."` command
    `  Cmd('Off Macro ' .. string.char(34) .. '${macroName}' .. string.char(34))`,
    `  return`,
    `end`,
  ].join(' ');
}

/**
 * Generates the complete grandMA3 2.5.x Macro XML, command script, and Timecode XML.
 *
 * The macro builds the Sequence and its cues with plain commands, then imports the
 * Timecode XML (`Import Timecode Library ... At Timecode N`). Building the timecode
 * tracks through Lua failed on grandMA3 onPC 2.5.1, so no Lua is used for it.
 *
 * With `includeTimecode: false` the macro builds only the Sequence and leaves the Timecode pool alone.
 *
 * Throws an error if `validateCompiledShow(show)` fails.
 */
export function generateMa3ExportBundle(show: CompiledShow, options: { includeTimecode?: boolean } = {}): Ma3ExportBundle {
  const includeTimecode = options.includeTimecode ?? true;
  const validation = validateCompiledShow(show);
  if (!validation.isValid) {
    throw new Error(
      `Export validation failed: ${validation.errors.join(' | ')}`
    );
  }

  const { config, cues, events } = show;
  const seqId = config.sequenceId;
  const tcId = config.timecodeId;
  const seqName = escapeMa3CommandString(resolveMa3SequenceName(config));
  const storeFlag = config.allowOverwriteExistingObjects ? '/Overwrite' : '/NoConfirm';
  const timecodeFileName = getMa3TimecodeFileName(config);

  const macroLines: Ma3MacroLine[] = [];
  const pushLine = (command: string, note?: string, wait: string = 'Follow') => {
    macroLines.push({
      index: macroLines.length + 1,
      command,
      wait,
      note,
    });
  };

  // 1. Overwrite protection / programmer cleanup
  if (!config.allowOverwriteExistingObjects) {
    pushLine(
      `Lua "${buildSafetyGuardLua(
        config,
        includeTimecode ? [`dp.sequences[${seqId}]`, `dp.timecodes[${tcId}]`] : [`dp.sequences[${seqId}]`],
        includeTimecode ? `Sequence ${seqId} or Timecode ${tcId}` : `Sequence ${seqId}`
      )}"`,
      includeTimecode
        ? 'Abort macro safely if Sequence or Timecode pool object already exists (Overwrite not authorized)'
        : 'Abort macro safely if the Sequence pool object already exists (Overwrite not authorized)',
      '0.05'
    );
  } else {
    pushLine(
      `Delete Sequence ${seqId} /NoConfirm`,
      `Authorized overwrite: clear existing Sequence ${seqId}`
    );
    if (includeTimecode) {
      pushLine(
        `Delete Timecode ${tcId} /NoConfirm`,
        `Authorized overwrite: clear existing Timecode ${tcId}`
      );
    }
  }

  // Clear programmer so cues contain NO programmed lighting values (placeholders only)
  pushLine('ClearAll', 'Ensure programmer is empty so cues contain no lighting values');

  // 2. Create Sequence
  pushLine(
    `Store Sequence ${seqId} "${seqName}" ${storeFlag}`,
    `Create Sequence ${seqId} ("${resolveMa3SequenceName(config)}")`
  );

  // 3. Create sequentially numbered Cues (1..N) with GO trigger, label, fade, and delay
  for (const cue of cues) {
    const escapedCueName = escapeMa3CommandString(cue.name);
    pushLine(
      `Store Sequence ${seqId} Cue ${cue.cueNumber} "${escapedCueName}" /NoConfirm`,
      `Cue ${cue.cueNumber} -> Marker "${cue.name}" (${cue.category})`
    );
    pushLine(
      `Set Sequence ${seqId} Cue ${cue.cueNumber} Property "TrigType" "${cue.trigType}"`,
      cue.trigType === 'Go'
        ? `Cue ${cue.cueNumber} starts by Go (timecode event)`
        : `Cue ${cue.cueNumber} starts by ${cue.trigType}, not from the timecode`
    );
    if (cue.trigTimeSeconds !== undefined) {
      pushLine(
        `Set Sequence ${seqId} Cue ${cue.cueNumber} Property "TrigTime" "${cue.trigTimeSeconds}"`,
        cue.trigType === 'Time'
          ? `Cue ${cue.cueNumber} fires ${cue.trigTimeSeconds}s after the previous cue`
          : `Cue ${cue.cueNumber} waits ${cue.trigTimeSeconds}s after the previous cue finishes`
      );
    }

    const fadeCmdValue =
      cue.cueFadeOut !== undefined
        ? `${cue.cueFadeIn}/${cue.cueFadeOut}`
        : `${cue.cueFadeIn}`;
    pushLine(
      `Sequence ${seqId} Cue ${cue.cueNumber} CueFade ${fadeCmdValue} CueDelay ${cue.cueDelay}`,
      `Preserve Cue ${cue.cueNumber} timing (Fade: ${fadeCmdValue}s, Delay: ${cue.cueDelay}s)`
    );
    if (cue.note) {
      pushLine(
        `Set Sequence ${seqId} Cue ${cue.cueNumber} Property "Note" "${escapeMa3CommandString(cue.note)}"`,
        `Write the cue comment to the MA3 cue Note`
      );
    }
  }

  // 4. Import the Timecode show (track + one Go event per cue) from the Timecode XML.
  //    The Sequence must exist first: the track Target and CueDestinations resolve by name.
  if (includeTimecode) {
    pushLine(
      `Import Timecode Library "${timecodeFileName}" At Timecode ${tcId}`,
      `Import Timecode ${tcId} with ${events.filter((e) => e.inTimecode).length} ${events[0]?.token ?? 'Go+'} events targeting Sequence ${seqId}`,
      '0.5'
    );
  }

  // 5. Listen to the Timecode slot, and bring in the song macro that gets the song ready to run.
  if (includeTimecode) {
    pushLine(
      `Set Timecode ${tcId} Property "TCSlot" "${timecodeSlotOf(config)}"`,
      `Timecode ${tcId} follows Timecode slot ${timecodeSlotOf(config)}`
    );
  }
  // A running macro must not import over itself: then the song macro is imported by hand (README).
  if (songMacroNo(config) !== config.macroId) {
    pushLine(
      `Import Macro Library "${songMacroFileName(config)}" At Macro ${songMacroNo(config)}`,
      `Song macro ${songMacroNo(config)}: selects this song and starts its timecode`,
      '0.5'
    );
  }

  // 6. Build grandMA3 2.5.x Macro XML
  const macroName = getMa3MacroName(config);
  const macroXml = buildMa3MacroXml(macroName, macroLines, cues.length, events.filter((e) => e.inTimecode).length);

  // 6. Build plain-text Command Script reference
  const macroCommandText = macroLines
    .map((l) => `# [${l.index}] ${l.note ?? ''}\n${l.command}`)
    .join('\n\n');

  // 7. Build the grandMA3 2.5.x Timecode Show XML
  const timecodeXml = buildMa3TimecodeXml(show);

  return {
    macroName,
    macroLines,
    macroXml,
    macroCommandText,
    timecodeXml,
    timecodeFileName,
    songMacroXml: buildSongMacroXml(songMacroName(config), buildSongMacroLines(seqId, includeTimecode ? tcId : undefined)),
    songMacroFileName: songMacroFileName(config),
  };
}
