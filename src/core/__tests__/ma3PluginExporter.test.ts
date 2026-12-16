import { describe, expect, it } from 'vitest';
import { compileShow } from '../compiler';
import { buildMa3BuildPlugin, toLuaString } from '../ma3PluginExporter';
import { ExportConfiguration, Marker } from '../../types/cueforge';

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
  ma3DataPoolName: 'CANCIONES',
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
    marker('b', 'Verse "1" \\ end\nline', 8.5, 'Structure'),
    marker('c', 'Hit', 15, 'Hit'),
  ],
  config
);

describe('grandMA3 build plugin', () => {
  it('escapes Lua strings so labels cannot break out of the data table', () => {
    expect(toLuaString('a"b\\c\nd')).toBe('"a\\"b\\\\c\\nd"');
  });

  it('embeds every cue with its time, fade and category, plus the preferred slots', () => {
    const plugin = buildMa3BuildPlugin(show);
    expect(plugin.fileBase).toBe('CueForge_CueForge_Test');
    expect(plugin.pluginLua).not.toContain('__CUEFORGE_DATA__');
    expect(plugin.pluginLua).toContain('preferredNo = 101');
    expect(plugin.pluginLua).toContain('dataPool = "CANCIONES"');
    expect(plugin.pluginLua).toContain('name = "Verse \\"1\\" \\\\ end\\nline"');
    expect(plugin.pluginLua).toContain('time = "8.500"');
    expect(plugin.pluginLua).toContain('category = "Hit"');
    expect(plugin.pluginLua).toContain('shippedFileName = "Timecode_101_CueForge_Test.xml"');
    expect(plugin.pluginLua.trimEnd().endsWith('return main')).toBe(true);
  });

  it('asks before overwriting, offers the next free slot, and reuses Appearances by name', () => {
    const lua = buildMa3BuildPlugin(show).pluginLua;
    expect(lua).toContain('name = "Sobrescribir"');
    expect(lua).toContain('next_free(seq_used, pref_seq)');
    expect(lua).toContain('find_by_name(used, app.name)');
    // Overwrite deletes first: importing onto an existing Timecode skipped its events on onPC 2.5.1
    expect(lua).toContain('run("Delete Timecode " .. tc_no .. " /NoConfirm")');
    expect(lua.indexOf('run("Delete Timecode')).toBeLessThan(lua.indexOf('run("Import Timecode Library'));
  });

  it('writes a plugin library XML that points at the Lua component', () => {
    const plugin = buildMa3BuildPlugin(show);
    expect(plugin.pluginXml).toContain('<UserPlugin Name="CueForge CueForge Test" Version="1.0.0.0">');
    expect(plugin.pluginXml).toContain('<ComponentLua Name="CueForge CueForge Test" FileName="CueForge_CueForge_Test.lua" />');
  });

  it('can leave Appearances out', () => {
    expect(buildMa3BuildPlugin(show, { includeCueAppearances: false }).pluginLua).toContain(
      'includeAppearances = false'
    );
  });
});

describe('cue comments', () => {
  it('carries a cue comment into the MA3 cue Note, and keeps private notes out', () => {
    const withComment = compileShow(
      [
        { ...marker('a', 'Intro', 2, 'Structure'), comment: '  Wash azul lento  ', notes: 'private' },
        marker('b', 'Drop', 8, 'Hit'),
      ],
      config
    );
    expect(withComment.cues[0].note).toBe('Wash azul lento');
    expect(withComment.cues[1].note).toBeUndefined();
    const lua = buildMa3BuildPlugin(withComment).pluginLua;
    expect(lua).toContain('note = "Wash azul lento"');
    expect(lua).toContain('Property \\"Note\\"');
    expect(lua).not.toContain('private');
  });
});

describe('appearances by section', () => {
  it('gives each cue the Appearance of the section it falls in, else its category', () => {
    const plugin = buildMa3BuildPlugin(show, { sections: [{ start: 0, end: 10, label: 'Verse' }, { start: 10, end: 30, label: 'Silence' }] });
    expect(plugin.pluginLua).toContain('key = "section:Verse"');
    expect(plugin.pluginLua).toContain('name = "CF_Verse"');
    expect(plugin.pluginLua).toContain('appearance = "section:Verse"');
    expect(plugin.pluginLua).toContain('appearance = "Hit"');
    expect(plugin.pluginLua).not.toContain('CF_Silence');
    expect(plugin.pluginLua).toContain('numbers[cue.appearance] or numbers[cue.category]');
  });
});
