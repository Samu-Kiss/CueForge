/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';
import { compileShow } from '../compiler';
import { buildMa3TimecodeXml } from '../ma3Exporter';
import { buildMa3BuildPlugin } from '../ma3PluginExporter';
import { ExportConfiguration, Marker } from '../../types/cueforge';
import FIXTURE from './fixtures/ma3-onpc-2.5.1/timecode_cueforge_test.xml?raw';
import NATIVE from './fixtures/ma3-onpc-2.5.1/native_export_goto.xml?raw';

// Regression guard: this XML was imported on grandMA3 onPC 2.5.1.1 and fired every cue.

const config: ExportConfiguration = {
  songTitle: 'CueForge Test',
  ma3Version: '2.5.x',
  sequenceId: 101,
  sequenceName: 'CueForge Test',
  timecodeId: 101,
  timecodeName: 'CueForge Test',
  macroId: 101,
  frameRate: 30,
  timecodeOffsetSeconds: 0,
  latencyCompensationMs: 0,
  executionMode: 'Go+',
  allowOverwriteExistingObjects: false,
  songDurationSeconds: 30,
};

const marker = (id: string, label: string, t: number, category: Marker['category']): Marker => ({
  id,
  label,
  timestampSeconds: t,
  category,
  origin: 'manual',
  confirmed: true,
  exportEnabled: true,
  fadeInSeconds: 1,
  delaySeconds: 0,
});

const markers = [
    marker('a', 'Intro', 2, 'Structure'),
    marker('b', 'Verse', 8.5, 'Structure'),
    marker('c', 'Hit', 15, 'Hit'),
    marker('d', 'Chorus', 20, 'Structure'),
  ];

const show = compileShow(markers, config);


describe('grandMA3 onPC 2.5.1 validated fixture', () => {
  it('writes each CmdEvent in the native layout MA3 exports (RealtimeCmd ExecToken)', () => {
    const nativeGoto = NATIVE.split('\n')
      .map((l) => l.trim())
      .find((l) => l.startsWith('<RealtimeCmd') && l.includes('ExecToken="Goto"'));
    const gotoShow = compileShow(markers, { ...config, executionMode: 'Goto(Status)' });
    const xml = buildMa3TimecodeXml(gotoShow);
    const ours = xml.split('\n').map((l) => l.trim());
    expect(ours).toContain('<CmdEvent Name="Goto" Time="2.000" CueDestination="Intro">');
    // Same RealtimeCmd as MA3's own export, plus the cue address it resolves on import.
    expect(ours.some((l) => l.startsWith(nativeGoto!.replace(/\/>$/, ' ValCueDestination="')))).toBe(true);
    expect(xml).toContain(`ValCueDestination="0.6.${config.sequenceId - 1}.1000"`);
    expect(xml).not.toContain(' Token=');
    expect(xml).not.toContain('ExecuteCommand');
  });

  it('keeps the event timing of the file onPC 2.5.1 imported', () => {
    for (const time of ['2.000', '8.500', '15.000', '20.000']) {
      expect(FIXTURE).toContain(`Time="${time}"`);
      expect(buildMa3TimecodeXml(show)).toContain(`Time="${time}"`);
    }
  });

  it('the build plugin carries the same timing, names and frame readout', () => {
    const lua = buildMa3BuildPlugin(show).pluginLua;
    for (const time of ['2.000', '8.500', '15.000', '20.000']) {
      expect(FIXTURE).toContain(`Time="${time}"`);
      expect(lua).toContain(`time = "${time}"`);
    }
    expect(lua).toContain('duration = "30.000"');
    expect(lua).toContain('frameReadout = "30 fps"');
    expect(lua).toContain('token = "Go+"');
    expect(lua).toContain('ValCueDestination=');
    expect(lua).toContain('ExecToken=');
  });
});
