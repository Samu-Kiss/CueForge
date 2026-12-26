import JSZip from 'jszip';
import { CompiledShow, ExportConfiguration } from '../types/cueforge';
import { buildMa3AppearancesXml, generateEnhancedMa3ExportBundle } from './ma3AppearanceAndMarkers';
import { resolveMa3DataPoolName, resolveMa3SequenceName } from './ma3Exporter';
import { buildMa3BuildPlugin } from './ma3PluginExporter';
import type { SongSection } from './sectionColors';

export interface ZipExportOptions {
  includeCueAppearances?: boolean;
  baseAppearancePoolId?: number;
  includeMarkerTrack?: boolean;
  /** Ship and import the Timecode show; off exports only the Sequence (default: true). */
  includeTimecode?: boolean;
  /** Song sections, so each cue's Appearance follows its section. */
  sections?: readonly SongSection[];
}

/**
 * Builds a ZIP archive formatted to match the exact grandMA3 USB drive directory structure:
 *
 * gma3_library/
 *   datapools/
 *     macros/
 *       Macro_{macroId}_{cleanTitle}.xml
 *     timecodes/
 *       Timecode_{timecodeId}_{cleanTitle}.xml
 *     plugins/
 *       CueForge_{cleanTitle}.xml + .lua
 *   appearances/
 *     Appearances_{cleanTitle}.xml
 * scripts/
 *   import_show.cmd
 * README_MA3_USB_IMPORT.txt
 */
export async function buildGrandMa3UsbZip(
  show: CompiledShow,
  config: ExportConfiguration,
  options: ZipExportOptions = {}
): Promise<Blob> {
  const zip = new JSZip();
  const cleanTitle = config.songTitle.replace(/[^a-zA-Z0-9_-]/g, '_');
  const includeTimecode = options.includeTimecode ?? true;
  const includeAppearances = options.includeCueAppearances ?? true;

  const bundle = generateEnhancedMa3ExportBundle(show, {
    includeCueAppearances: options.includeCueAppearances ?? true,
    baseAppearancePoolId: options.baseAppearancePoolId ?? 101,
    includeMarkerTrack: options.includeMarkerTrack ?? true,
    includeTimecode,
  });

  // Folder 1: gma3_library/datapools/macros/
  const macrosFolder = zip.folder('gma3_library/datapools/macros');
  macrosFolder?.file(`Macro_${config.macroId}_${cleanTitle}.xml`, bundle.macroXml);
  macrosFolder?.file(bundle.songMacroFileName, bundle.songMacroXml);

  // Folder 2: gma3_library/datapools/timecodes/ (the build macro imports this file by name)
  if (includeTimecode) {
    const timecodesFolder = zip.folder('gma3_library/datapools/timecodes');
    timecodesFolder?.file(bundle.timecodeFileName, bundle.timecodeXml);
  }

  // Folder 3: gma3_library/appearances/ (grandMA3 keeps Appearances outside datapools)
  if (includeAppearances && bundle.appearances) {
    const appearancesFolder = zip.folder('gma3_library/appearances');
    appearancesFolder?.file(`Appearances_${cleanTitle}.xml`, buildMa3AppearancesXml(bundle.appearances));
  }

  // Folder 4: gma3_library/datapools/plugins/ (recommended builder: asks where to put things)
  const plugin = buildMa3BuildPlugin(show, {
    includeCueAppearances: includeAppearances,
    includeTimecode,
    baseAppearancePoolId: options.baseAppearancePoolId ?? 101,
    sections: options.sections,
  });
  const pluginsFolder = zip.folder('gma3_library/datapools/plugins');
  pluginsFolder?.file(`${plugin.fileBase}.xml`, plugin.pluginXml);
  pluginsFolder?.file(`${plugin.fileBase}.lua`, plugin.pluginLua);

  // Folder 5: scripts/
  const scriptsFolder = zip.folder('scripts');
  scriptsFolder?.file(`${cleanTitle}_commands.cmd`, bundle.macroCommandText);

  // Readme instructions
  const dataPool = resolveMa3DataPoolName(config);
  const macroFileName = `Macro_${config.macroId}_${cleanTitle}.xml`;
  const readmeContent = `================================================================================
CueForge — grandMA3 2.5.x Show Import Instructions
Show: ${config.songTitle}
Sequence: #${config.sequenceId} "${resolveMa3SequenceName(config)}" (DataPool "${dataPool}")
Timecode: ${includeTimecode ? `#${config.timecodeId} "${config.timecodeName}"` : 'not included'}
Appearances: ${includeAppearances ? 'included' : 'not included'}
Macro: #${config.macroId}
Frame Rate: ${config.frameRate} fps
${includeTimecode ? `Cues & Events: ${show.cues.length} (Strict 1:1:1 Invariant Guaranteed)` : `Cues: ${show.cues.length}`}
================================================================================

HOW TO IMPORT INTO GRANDMA3 2.5 (CONSOLE OR ONPC):

1. COPY THE FILES INTO A gma3_library FOLDER:
   - onPC (Windows): copy the gma3_library folder from this ZIP over
       C:\\ProgramData\\MALightingTechnology\\gma3_library
   - onPC (macOS): ~/MALightingTechnology/gma3_library
   - Console: copy the gma3_library folder into the grandMA3 folder of a USB
     drive (FAT32 or exFAT) and select the drive (SelectDrive, or the drive
     selector in the import dialog).
   Resulting layout:
     gma3_library/datapools/macros/${macroFileName}
     gma3_library/datapools/macros/${bundle.songMacroFileName}
${includeTimecode ? `     gma3_library/datapools/timecodes/${bundle.timecodeFileName}\n` : ''}${includeAppearances ? `     gma3_library/appearances/Appearances_${cleanTitle}.xml\n` : ''}
2. RECOMMENDED: IMPORT AND RUN THE BUILD PLUGIN
     Import Plugin Library "${plugin.fileBase}.xml" At Plugin <any free slot>
   Then tap the plugin in the Plugin pool. It:
     a) checks Sequence ${config.sequenceId}${includeTimecode ? ` and Timecode ${config.timecodeId}` : ''}; if a slot is busy it asks
        whether to overwrite it, use the next free slot, or a number you type;
     b) creates the Sequence with all ${show.cues.length} cues (trigger Go, fade, delay);
${includeTimecode ? `     c) writes and imports the Timecode for the active DataPool, with ${show.events.filter((e) => e.inTimecode).length} events;\n` : ''}${includeAppearances ? '     d) reuses CueForge Appearances that already exist and creates only the missing ones;\n' : ''}     e) creates the song macro (see 4) in the same number as the Sequence;
     f) shows a summary of the slots it used.

3. ALTERNATIVE: THE BUILD MACRO (only for empty slots, no questions asked)
${includeTimecode ? `   The timecode track targets ShowData.DataPools.${dataPool}.Sequences; run it with
   DataPool "${dataPool}" selected and Sequence ${config.sequenceId} / Timecode ${config.timecodeId} free.` : `   Run it with DataPool "${dataPool}" selected and Sequence ${config.sequenceId} free.`}
     Import Macro Library "${macroFileName}" At Macro ${config.macroId}
     Go Macro ${config.macroId}
   A macro cannot stop itself: if the slots are busy it overwrites them.
${config.macroId === config.sequenceId
  ? `   Then replace it with the song macro (same number as the Sequence):
     Delete Macro ${config.macroId} /NoConfirm
     Import Macro Library "${bundle.songMacroFileName}" At Macro ${config.sequenceId}
`
  : `   It also imports the song macro into Macro ${config.sequenceId}.
`}
4. THE SONG MACRO (to run the show, one per song)
   Named like the song. Press it to get this song ready:
     - turns off the CueForge song selected before (its Sequence${includeTimecode ? ' and Timecode' : ''});
     - selects Sequence ${config.sequenceId}, so the master Go / Go- keys run it;
${includeTimecode ? `     - starts Timecode ${config.timecodeId}, which follows Timecode slot ${config.timecodeSlot ?? 1}: the cues fire
       when your timecode (CueForge, a playback computer) reaches them.
` : ''}   Put the song macros of your setlist in a layout or on executors to switch songs with one press.

Generated by CueForge on ${new Date().toISOString()}.
`;

  zip.file('README_MA3_USB_IMPORT.txt', readmeContent);

  return await zip.generateAsync({ type: 'blob' });
}
