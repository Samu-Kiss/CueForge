import { describe, expect, it } from 'vitest';
import { compileShow } from '../compiler';
import { validateCompiledShow } from '../validator';
import { buildMa3TimecodeXml, generateMa3ExportBundle } from '../ma3Exporter';
import { buildMa3BuildPlugin } from '../ma3PluginExporter';
import { ExportConfiguration, Marker } from '../../types/cueforge';

const config: ExportConfiguration = {
  songTitle: 'Triggers', ma3Version: '2.5.x', sequenceId: 5, sequenceName: 'Triggers', timecodeId: 5,
  timecodeName: 'Triggers TC', macroId: 5, frameRate: 30, timecodeOffsetSeconds: 0, latencyCompensationMs: 0,
  executionMode: 'Goto(Status)', allowOverwriteExistingObjects: false, songDurationSeconds: 60,
};

const marker = (id: string, label: string, t: number, extra: Partial<Marker> = {}): Marker => ({
  id, label, timestampSeconds: t, category: 'Structure', origin: 'manual', confirmed: true, exportEnabled: true,
  fadeInSeconds: 0, delaySeconds: 0, ...extra,
});

const markers = [
  marker('a', 'Intro', 2, { trigger: 'Time' }), // first cue: always Go
  marker('b', 'Verse', 10, { fadeInSeconds: 3, delaySeconds: 1 }),
  marker('c', 'Hit', 12.5, { trigger: 'Time' }),
  marker('d', 'Build', 20, { trigger: 'Follow' }),
  marker('e', 'Late', 20.5, { trigger: 'Follow', fadeInSeconds: 1 }),
];

describe('cue triggers', () => {
  const show = compileShow(markers, { ...config });
  // Late follows Build, which has no fade: give Build a 2 s fade to make Late fire late.
  const lateShow = compileShow(markers.map((m) => (m.id === 'd' ? { ...m, fadeInSeconds: 2 } : m)), config);

  it('keeps the first cue on Go and computes trigger times from the gaps', () => {
    expect(show.cues.map((c) => c.trigType)).toEqual(['Go', 'Go', 'Time', 'Follow', 'Follow']);
    expect(show.cues[2].trigTimeSeconds).toBe(2.5); // 12.5 - 10
    // Follow after Hit (no fade): wait = 7.5 s gap
    expect(show.cues[3].trigTimeSeconds).toBe(7.5);
    expect(show.cues[4].trigTimeSeconds).toBe(0.5);
    expect(lateShow.cues[4]).toMatchObject({ trigTimeSeconds: 0, followLateSeconds: 1.5 });
  });

  it('leaves Time and Follow cues out of the timecode show', () => {
    expect(show.events.map((e) => e.inTimecode)).toEqual([true, true, false, false, false]);
    const xml = buildMa3TimecodeXml(show);
    expect(xml.match(/<CmdEvent /g)).toHaveLength(2);
    expect(xml).not.toContain('CueDestination="Hit"');
    expect(validateCompiledShow(show).isValid).toBe(true);
  });

  it('warns when a Follow cue cannot keep its time', () => {
    const report = validateCompiledShow(lateShow);
    expect(report.isValid).toBe(true);
    expect(report.checks.find((c) => c.id === 'follow-timing')?.passed).toBe(false);
  });

  it('sets TrigType and TrigTime in the macro and the plugin', () => {
    const macro = generateMa3ExportBundle(show).macroCommandText;
    expect(macro).toContain('Set Sequence 5 Cue 3 Property "TrigType" "Time"');
    expect(macro).toContain('Set Sequence 5 Cue 3 Property "TrigTime" "2.5"');
    expect(macro).toContain('Set Sequence 5 Cue 4 Property "TrigType" "Follow"');
    expect(macro).toContain('Set Sequence 5 Cue 1 Property "TrigType" "Go"');
    const lua = buildMa3BuildPlugin(show).pluginLua;
    expect(lua).toContain('trig = "Time"');
    expect(lua).toContain('trigTime = "2.5"');
    expect(lua).toContain('inTimecode = false');
    expect(lua).toContain('eventCount = 2');
  });
});
