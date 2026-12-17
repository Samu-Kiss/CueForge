import { describe, expect, it } from 'vitest';
import { applyFeedback, feedbackKey, readFeedback, recordFeedback } from '../feedback';

const memory = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; };
const c = (kind: string, label: string, ms = 1000) => ({ id: `ml:moment:${kind}:${ms}`, suggestedLabel: `${label} (suggested)` });

describe('learning from confirmed and dismissed suggestions', () => {
  it('keys moments by kind, entries by part, and skips section cues', () => {
    expect(feedbackKey(c('half-time', 'Half time · Crash'))).toBe('half-time');
    expect(feedbackKey(c('entry', 'Vocals in · Crash'))).toBe('entry|Vocals in');
    expect(feedbackKey({ id: 'ml:drop:5000', suggestedLabel: 'Drop (suggested)' })).toBe('drop');
    expect(feedbackKey({ id: 'ml:section:0', suggestedLabel: 'Intro (suggested)' })).toBeNull();
  });
  it('stops suggesting a kind the user keeps dismissing, and keeps the ones they confirm', () => {
    const store = memory();
    recordFeedback([c('half-time', 'Half time', 1), c('half-time', 'Half time', 2)], 'dismissed', store);
    expect(applyFeedback([c('half-time', 'Half time')], readFeedback(store)).kept).toHaveLength(1);
    recordFeedback([c('half-time', 'Half time', 3)], 'dismissed', store);
    recordFeedback([c('entry', 'Vocals in')], 'accepted', store);
    const { kept, hidden } = applyFeedback([c('half-time', 'Half time'), c('entry', 'Vocals in'), c('entry', 'Melody in')], readFeedback(store));
    expect(kept.map((k) => k.suggestedLabel)).toEqual(['Vocals in (suggested)', 'Melody in (suggested)']);
    expect(hidden).toEqual([{ key: 'half-time', name: 'Half time', count: 1 }]);
  });
  it('keeps a kind that is confirmed often enough', () => {
    const store = memory();
    recordFeedback([c('crash', 'Crash', 1), c('crash', 'Crash', 2), c('crash', 'Crash', 3)], 'dismissed', store);
    recordFeedback([c('crash', 'Crash', 4)], 'accepted', store);
    expect(applyFeedback([c('crash', 'Crash')], readFeedback(store)).kept).toHaveLength(1);
  });
});
