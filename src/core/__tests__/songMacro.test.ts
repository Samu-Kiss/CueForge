import { describe, expect, it } from 'vitest';
import { compileShow } from '../compiler';
import { generateMa3ExportBundle } from '../ma3Exporter';
import { buildMa3BuildPlugin } from '../ma3PluginExporter';
import { buildSongMacroLines } from '../ma3SongMacro';
import { ExportConfiguration, Marker } from '../../types/cueforge';

const config: ExportConfiguration = {
  songTitle: 'Grande Eres', ma3Version: '2.5.x', sequenceId: 101, sequenceName: 'GRANDE ERES', timecodeId: 101,
  timecodeName: 'GRANDE_ERES_TC', macroId: 101, frameRate: 30, timecodeOffsetSeconds: 3600, latencyCompensationMs: 0,
  executionMode: 'Goto(Status)', allowOverwriteExistingObjects: false, songDurationSeconds: 60, timecodeSlot: 3,
};
const markers: Marker[] = [1, 5].map((t, i) => ({
  id: `m${i}`, label: `Cue ${i + 1}`, timestampSeconds: t, category: 'Structure', origin: 'manual', confirmed: true,
  exportEnabled: true, fadeInSeconds: 0, delaySeconds: 0,
}));

describe('song macro', () => {
  const show = compileShow(markers, config);

  it('turns off the previous song, selects this one and starts its timecode', () => {
    expect(buildSongMacroLines(101, 102).map((l) => l.command)).toEqual([
      'Off Sequence $CueForgeSong',
      'Off Timecode $CueForgeTimecode',
      'SetGlobalVariable CueForgeSong 101',
      'SetGlobalVariable CueForgeTimecode 102',
      'Select Sequence 101',
      'Go Timecode 102',
    ]);
    expect(buildSongMacroLines(101).map((l) => l.command)).toContain('DeleteGlobalVariable CueForgeTimecode');
    expect(buildSongMacroLines(101).map((l) => l.command)).not.toContain('Go Timecode 101');
  });

  it('is shipped in the build macro with the timecode slot', () => {
    const bundle = generateMa3ExportBundle(show);
    const commands = bundle.macroLines.map((l) => l.command);
    expect(commands).toContain('Set Timecode 101 Property "TCSlot" "3"');
    // Build macro and Sequence share 101: the running macro must not import over itself.
    expect(commands.some((c) => c.startsWith('Import Macro Library'))).toBe(false);
    const other = generateMa3ExportBundle(compileShow(markers, { ...config, macroId: 90 }));
    expect(other.macroLines.map((l) => l.command)).toContain(`Import Macro Library "${bundle.songMacroFileName}" At Macro 101`);
    expect(bundle.songMacroXml).toContain('<Macro Name="GRANDE ERES">');
    expect(bundle.songMacroXml).toContain('Command="Go Timecode 101"');
    const noTc = generateMa3ExportBundle(show, { includeTimecode: false });
    expect(noTc.macroLines.map((l) => l.command).some((c) => c.includes('TCSlot'))).toBe(false);
    expect(noTc.songMacroXml).not.toContain('Go Timecode');
  });

  it('is created by the plugin', () => {
    const lua = buildMa3BuildPlugin(show).pluginLua;
    expect(lua).toContain('timecodeSlot = 3');
    expect(lua).toContain('store_song_macro(seq_name, seq_no');
    expect(lua).toContain('seqVar = "CueForgeSong"');
  });
});
