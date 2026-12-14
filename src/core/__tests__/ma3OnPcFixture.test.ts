import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { compileShow } from '../compiler';
import { buildMa3TimecodeXml } from '../ma3Exporter';
import { buildMa3BuildPlugin } from '../ma3PluginExporter';
import { ExportConfiguration, Marker } from '../../types/cueforge';

// Regression guard: this XML was imported on grandMA3 onPC 2.5.1.1 and fired every cue.
const FIXTURE = readFileSync(
  join(__dirname, 'fixtures', 'ma3-onpc-2.5.1', 'timecode_cueforge_test.xml'),
  'utf8'
);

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

const show = compileShow(
  [
    marker('a', 'Intro', 2, 'Structure'),
    marker('b', 'Verse', 8.5, 'Structure'),
    marker('c', 'Hit', 15, 'Hit'),
    marker('d', 'Chorus', 20, 'Structure'),
  ],
  config
);

const withoutComments = (xml: string) =>
  xml
    .split('\n')
    .filter((line) => !line.trim().startsWith('<!--'))
    .join('\n')
    .trim();

describe('grandMA3 onPC 2.5.1 validated fixture', () => {
  it('Timecode XML matches the file grandMA3 onPC 2.5.1 accepted', () => {
    expect(withoutComments(buildMa3TimecodeXml(show))).toBe(withoutComments(FIXTURE));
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
  });
});
