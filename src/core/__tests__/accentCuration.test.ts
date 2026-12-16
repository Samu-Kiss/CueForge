import { describe, expect, it } from 'vitest';
import { curateAccents } from '../accentCuration';
import type { TransientCandidate } from '../multiBandAnalysis';

const hit = (t: number, energy: number, stem: string, band: TransientCandidate['band'] = 'full'): TransientCandidate => ({
  id: `${stem}:${band}:${Math.round(t * 1000)}`, timestampSeconds: t, band, energyScore: energy, sourceStemName: stem,
  suggestedLabel: `${stem} · Attack`, suggestedCategory: 'Hit', suggestedFadeIn: 0, suggestedDelay: 0, eventKind: 'attack',
});

describe('curateAccents', () => {
  it('merges one hit seen by several stems and bands into one suggestion', () => {
    const raw = [hit(10, 0.9, 'Drums', 'low'), hit(10.01, 0.7, 'Drums', 'high'), hit(10.02, 0.8, 'Bass'), hit(10.03, 0.6, 'Mix'), hit(10.05, 0.5, 'Other')];
    const out = curateAccents(raw, 20, 0.5);
    expect(out).toHaveLength(1);
    expect(out[0].timestampSeconds).toBe(10);
    expect(out[0].suggestedLabel).toBe('Drums + Bass + hit');
  });

  it('drops weak detections and keeps the density reasonable', () => {
    // 240 s of 16th-note hats (8 per second) with a loud hit every 4 s.
    const raw: TransientCandidate[] = [];
    for (let t = 0; t < 240; t += 0.125) raw.push(hit(Number(t.toFixed(3)), 0.05 + (Math.round(t * 8) % 3) * 0.05, 'Drums', 'high'));
    for (let t = 2; t < 240; t += 4) raw.push(hit(t + 0.03, 0.95, 'Drums', 'low'));
    const out = curateAccents(raw, 240, 0.5);
    expect(out.length).toBeLessThanOrEqual(110);
    expect(out.every((c) => c.energyScore >= 0.2)).toBe(true);
    // Every loud hit survives.
    for (let t = 2; t < 240; t += 4) expect(out.some((c) => Math.abs(c.timestampSeconds - t) < 0.08)).toBe(true);
  });

  it('gives more suggestions at higher sensitivity', () => {
    const raw: TransientCandidate[] = [];
    for (let t = 0; t < 120; t += 0.5) raw.push(hit(t, 0.4 + 0.5 * Math.abs(Math.sin(t)), 'Mix'));
    expect(curateAccents(raw, 120, 0.9).length).toBeGreaterThan(curateAccents(raw, 120, 0.3).length);
  });
});

describe('accent density and grid', () => {
  // 240 s of strong-ish hits every 0.25 s, some between the 8th notes.
  const hits = Array.from({ length: 960 }, (_, i) => ({
    id: `h${i}`, timestampSeconds: i * 0.25 + (i % 7 === 0 ? 0.11 : 0), band: 'full' as const,
    energyScore: 0.4 + 0.5 * ((i * 37) % 11) / 10, suggestedLabel: 'Hit', suggestedCategory: 'Hit' as const,
    suggestedFadeIn: 0, suggestedDelay: 0, eventKind: 'attack' as const,
  }));
  const beats = Array.from({ length: 481 }, (_, i) => i * 0.5);

  it('keeps a low sensitivity sparse: about one suggestion every 9 s at 20 %', () => {
    const out = curateAccents(hits, 240, 0.2);
    expect(out.length).toBeGreaterThan(15);
    expect(out.length).toBeLessThanOrEqual(30);
  });

  it('prefers hits on the beat grid', () => {
    const out = curateAccents(hits, 240, 0.5, beats);
    const off = out.filter((c) => Math.abs(c.timestampSeconds * 4 - Math.round(c.timestampSeconds * 4)) > 0.2);
    expect(off.length).toBe(0);
  });

  it('keeps few stem entries, one per stem every few bars', () => {
    const entries = Array.from({ length: 40 }, (_, i) => ({
      id: `e${i}`, timestampSeconds: i * 6, band: 'full' as const, energyScore: 0.8, suggestedLabel: 'Vocals in',
      suggestedCategory: 'Effect' as const, suggestedFadeIn: 0.3, suggestedDelay: 0, eventKind: 'entry' as const, sourceStemId: 'vox',
    }));
    const out = curateAccents(entries, 240, 0.2);
    expect(out.length).toBeLessThanOrEqual(10);
    for (let i = 1; i < out.length; i++) expect(out[i].timestampSeconds - out[i - 1].timestampSeconds).toBeGreaterThanOrEqual(11);
  });
});
