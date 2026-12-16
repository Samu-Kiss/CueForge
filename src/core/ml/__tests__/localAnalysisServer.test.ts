import { describe, expect, it } from 'vitest';
import { encodeAnalyzeBody, localServerEnabled, sectionsFromAllInOne } from '../localAnalysisServer';

describe('local analysis server client', () => {
  it('encodes the header and samples the way server.py parses them', () => {
    const body = encodeAnalyzeBody(44100, [{ name: 'mix', samples: new Float32Array([0.5, -1]) }]);
    const view = new DataView(body.buffer);
    const headerLength = view.getUint32(0, true);
    const header = JSON.parse(new TextDecoder().decode(body.slice(4, 4 + headerLength)));
    expect(header).toEqual({ sampleRate: 44100, sources: [{ name: 'mix', length: 2 }] });
    expect(view.getFloat32(4 + headerLength, true)).toBe(0.5);
    expect(view.getFloat32(8 + headerLength, true)).toBe(-1);
    expect(body.length).toBe(4 + headerLength + 8);
  });

  it('maps All-In-One labels and folds short start/end markers into neighbours', () => {
    const sections = sectionsFromAllInOne([
      { start: 0, end: 0.23, label: 'start' },
      { start: 0.23, end: 15, label: 'intro' },
      { start: 15, end: 30, label: 'verse' },
      { start: 30, end: 45, label: 'break' },
      { start: 45, end: 60, label: 'chorus' },
      { start: 60, end: 70, label: 'inst' },
      { start: 70, end: 70.6, label: 'end' },
    ], 70.6);
    expect(sections).toEqual([
      { start: 0, end: 15, label: 'Intro' },
      { start: 15, end: 30, label: 'Verse' },
      { start: 30, end: 45, label: 'Breakdown' },
      { start: 45, end: 60, label: 'Chorus' },
      { start: 60, end: 70.6, label: 'Instrumental' },
    ]);
  });

  it('keeps long silences as their own section', () => {
    const sections = sectionsFromAllInOne([
      { start: 0, end: 3, label: 'start' },
      { start: 3, end: 20, label: 'verse' },
      { start: 20, end: 25, label: 'end' },
    ], 25);
    expect(sections.map((s) => s.label)).toEqual(['Silence', 'Verse', 'Silence']);
  });
});

describe('binary analysis response', () => {
  it('decodes the JSON head and int16 stems', async () => {
    const { decodeAnalyzeResponse } = await import('../localAnalysisServer');
    const head = new TextEncoder().encode(JSON.stringify({ device: 'cuda', segments: [], stems: [{ name: 'drums', length: 2, scale: 0.5 / 32767 }] }));
    const buffer = new ArrayBuffer(4 + head.length + 4);
    const view = new DataView(buffer);
    view.setUint32(0, head.length, true);
    new Uint8Array(buffer, 4, head.length).set(head);
    view.setInt16(4 + head.length, 32767, true);
    view.setInt16(6 + head.length, -32767, true);
    const result = decodeAnalyzeResponse(buffer);
    expect(result.device).toBe('cuda');
    expect(result.stems?.drums?.[0]).toBeCloseTo(0.5, 5);
    expect(result.stems?.drums?.[1]).toBeCloseTo(-0.5, 5);
  });
});

describe('localServerEnabled', () => {
  it('looks for the server when CueForge runs on this computer', () => {
    expect(localServerEnabled('localhost', null)).toBe(true);
    expect(localServerEnabled('127.0.0.1', null)).toBe(true);
  });
  it('does not look for it on a public host unless the user turned it on', () => {
    expect(localServerEnabled('cueforge.netlify.app', null)).toBe(false);
    expect(localServerEnabled('cueforge.netlify.app', 'on')).toBe(true);
    expect(localServerEnabled('localhost', 'off')).toBe(false);
  });
});
