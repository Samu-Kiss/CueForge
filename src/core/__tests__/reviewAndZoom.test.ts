import { describe, expect, it } from 'vitest';
import { compileShow } from '../compiler';
import { validateCompiledShow } from '../validator';
import { activeCueIdAt } from '../activeCue';
import { cueNameFromSuggestion, promoteCandidateToMarker, type TransientCandidate } from '../multiBandAnalysis';
import { sanitizeExportConfiguration, sanitizeMarker } from '../projectPersistence';
import { wheelZoomMultiplier, zoomViewportAround } from '../timelineNavigation';
import type { ExportConfiguration, Marker } from '../../types/cueforge';

const config: ExportConfiguration = {
  songTitle: 'Song', ma3Version: '2.5.x', sequenceId: 101, sequenceName: 'Seq', timecodeId: 101, timecodeName: 'TC',
  macroId: 101, frameRate: 30, timecodeOffsetSeconds: 3600, latencyCompensationMs: 0, executionMode: 'Goto(Status)',
  allowOverwriteExistingObjects: false, songDurationSeconds: 120,
};
const cue = (id: string, t: number, label: string, extra: Partial<Marker> = {}): Marker => ({
  id, label, timestampSeconds: t, category: 'Hit', origin: 'manual', confirmed: true, exportEnabled: true,
  fadeInSeconds: 0, delaySeconds: 0, ...extra,
});

describe('export in capitals', () => {
  const markers = [cue('a', 1, 'Kick pulse'), cue('b', 5, 'Señal ñandú')];

  it('keeps names as typed by default', () => {
    const show = compileShow(markers, config);
    expect(show.cues.map((c) => c.name)).toEqual(['Kick pulse', 'Señal ñandú']);
  });

  it('puts every cue name and event destination in capitals and still validates', () => {
    const show = compileShow(markers, { ...config, uppercaseCueNames: true });
    expect(show.cues.map((c) => c.name)).toEqual(['KICK PULSE', 'SEÑAL ÑANDÚ']);
    expect(show.events.map((e) => e.cueDestinationName)).toEqual(['KICK PULSE', 'SEÑAL ÑANDÚ']);
    expect(show.events.map((e) => e.label)).toEqual(['KICK PULSE', 'SEÑAL ÑANDÚ']);
    expect(markers[0].label).toBe('Kick pulse');
    expect(validateCompiledShow(show).isValid).toBe(true);
  });

  it('saves the option with the project', () => {
    expect(sanitizeExportConfiguration({ ...config, uppercaseCueNames: true }).uppercaseCueNames).toBe(true);
    expect(sanitizeExportConfiguration(config).uppercaseCueNames).toBeUndefined();
  });
});

describe('cue running at the playhead', () => {
  const list = [cue('a', 2, 'A'), cue('b', 4, 'B'), cue('off', 5, 'Off', { exportEnabled: false }), cue('c', 8, 'C')];
  it('is the last cue that started, skipping cues left out of export', () => {
    expect(activeCueIdAt(list, 0)).toBeNull();
    expect(activeCueIdAt(list, 2)).toBe('a');
    expect(activeCueIdAt(list, 5.5)).toBe('b');
    expect(activeCueIdAt(list, 100)).toBe('c');
  });
});

describe('analysis names', () => {
  const candidate: TransientCandidate = {
    id: 'x', timestampSeconds: 3, band: 'low', energyScore: 0.9, suggestedLabel: 'Kick hit (suggested)',
    suggestedCategory: 'Hit', suggestedFadeIn: 0, suggestedDelay: 0,
  };

  it('names suggestions like the console: what plays + what it does', () => {
    expect(cueNameFromSuggestion('Kick hit (suggested)')).toBe('Kick Hit');
    expect(cueNameFromSuggestion('Drums + bass hit')).toBe('Drums + Bass Hit');
    expect(cueNameFromSuggestion('Pre-chorus (suggested)', false)).toBe('Pre-chorus');
  });

  it('remembers the analysis name on the cue and keeps it through a save', () => {
    const marker = promoteCandidateToMarker(candidate);
    expect(marker.label).toBe('Kick Hit');
    expect(marker.analysisLabel).toBe('Kick Hit');
    const renamed = sanitizeMarker({ ...marker, label: 'Kick Pulse' }, 0);
    expect(renamed.label).toBe('Kick Pulse');
    expect(renamed.analysisLabel).toBe('Kick Hit');
    // Old projects have no analysis name and load as before.
    expect(sanitizeMarker(cue('old', 1, 'Old'), 0).analysisLabel).toBeUndefined();
  });
});

describe('timeline zoom', () => {
  const full = { startSeconds: 0, visibleDurationSeconds: 120, zoomFactor: 1 };

  it('keeps the time under the pointer in place', () => {
    const zoomed = zoomViewportAround(full, 120, 4, 90, 0.75);
    expect(zoomed.visibleDurationSeconds).toBeCloseTo(30);
    expect(zoomed.startSeconds + 0.75 * zoomed.visibleDurationSeconds).toBeCloseTo(90);
    const more = zoomViewportAround(zoomed, 120, 8, 90, 0.75);
    expect(more.startSeconds + 0.75 * more.visibleDurationSeconds).toBeCloseTo(90);
  });

  it('keeps an on-screen anchor where it is when no ratio is given and clamps at the ends', () => {
    const view = { startSeconds: 40, visibleDurationSeconds: 40, zoomFactor: 3 };
    const zoomed = zoomViewportAround(view, 120, 6, 50);
    expect((50 - zoomed.startSeconds) / zoomed.visibleDurationSeconds).toBeCloseTo(0.25);
    expect(zoomViewportAround(view, 120, 6, 119, 0).startSeconds).toBeCloseTo(100);
    expect(zoomViewportAround(view, 120, 0.5, 50)).toEqual(full);
  });

  it('small zoom steps add up instead of stalling', () => {
    let view = full;
    for (let i = 0; i < 20; i++) view = zoomViewportAround(view, 120, view.zoomFactor * 1.02, 60, 0.5);
    expect(view.zoomFactor).toBeCloseTo(Math.pow(1.02, 20), 5);
  });

  it('turns wheel movement into a zoom step proportional to it', () => {
    expect(wheelZoomMultiplier(-100)).toBeCloseTo(1.25);
    expect(wheelZoomMultiplier(100)).toBeCloseTo(0.8);
    expect(wheelZoomMultiplier(-3, 1)).toBeCloseTo(Math.pow(1.25, 0.99));
    expect(wheelZoomMultiplier(-4)).toBeGreaterThan(1);
    expect(wheelZoomMultiplier(-4)).toBeLessThan(1.02);
    expect(wheelZoomMultiplier(0)).toBe(1);
  });
});

import { isAcceptedSuggestion } from '../multiBandAnalysis';
describe('accepted suggestions are not suggested again', () => {
  const candidate = { suggestedLabel: 'Kick hit (suggested)', suggestedCategory: 'Hit', timestampSeconds: 12 };
  it('matches the cue it became, even after a rename', () => {
    expect(isAcceptedSuggestion({ origin: 'analysis', label: 'Kick Hit', timestampSeconds: 12 }, candidate)).toBe(true);
    expect(isAcceptedSuggestion({ origin: 'analysis', label: 'Kick Pulse', analysisLabel: 'Kick Hit', timestampSeconds: 12.05 }, candidate)).toBe(true);
    expect(isAcceptedSuggestion({ origin: 'analysis', label: 'Kick Hit', timestampSeconds: 13 }, candidate)).toBe(false);
    expect(isAcceptedSuggestion({ origin: 'manual', label: 'Kick Hit', timestampSeconds: 12 }, candidate)).toBe(false);
  });
});
