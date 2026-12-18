import { describe, expect, it } from 'vitest';
import { clickMode, selectionAfterClick, selectionInRange } from '../cueSelection';
import type { Marker } from '../../types/cueforge';

const m = (id: string, t: number) => ({ id, label: id, timestampSeconds: t, category: 'Hit', origin: 'manual', confirmed: true, exportEnabled: true }) as Marker;
const cues = [m('a', 1), m('b', 2), m('c', 3), m('d', 4)];
const ids = (s: Set<string>) => [...s].sort();

describe('selecting cues on the timeline', () => {
  it('a plain click selects only that cue', () => {
    expect(ids(selectionAfterClick(cues, new Set(['a', 'b']), 'a', 'c', 'only'))).toEqual(['c']);
  });
  it('click one, Ctrl+click another gives both; Ctrl+click again removes it', () => {
    const two = selectionAfterClick(cues, new Set(['a']), 'a', 'c', 'toggle');
    expect(ids(two)).toEqual(['a', 'c']);
    expect(ids(selectionAfterClick(cues, two, 'c', 'c', 'toggle'))).toEqual(['a']);
    // Only focused, nothing selected yet: the focused one stays in.
    expect(ids(selectionAfterClick(cues, new Set(), 'b', 'd', 'toggle'))).toEqual(['b', 'd']);
  });
  it('Shift+click selects the range from the last one clicked', () => {
    expect(ids(selectionAfterClick(cues, new Set(['a']), 'd', 'b', 'range'))).toEqual(['b', 'c', 'd']);
    expect(ids(selectionAfterClick(cues, new Set(['a']), 'd', 'c', 'add-range'))).toEqual(['a', 'c', 'd']);
  });
  it('modifiers map to modes', () => {
    expect(clickMode({ ctrlKey: true, metaKey: false, shiftKey: false })).toBe('toggle');
    expect(clickMode({ ctrlKey: false, metaKey: true, shiftKey: false })).toBe('toggle');
    expect(clickMode({ ctrlKey: false, metaKey: false, shiftKey: true })).toBe('range');
  });
  it('a marquee selects what lies between its two times', () => {
    expect(ids(selectionInRange(cues, 3.5, 1.5))).toEqual(['b', 'c']);
    expect(ids(selectionInRange(cues, 3.5, 2.5, new Set(['a'])))).toEqual(['a', 'c']);
  });
});

import { cueHistory, editCues, stepCues } from '../cueHistory';
describe('one drag, one undo step', () => {
  it('collapses edits that share a gesture key', () => {
    let h = cueHistory(cues);
    const move = (t: number) => (prev: Marker[]) => prev.map((x) => (x.id === 'a' ? { ...x, timestampSeconds: t } : x));
    h = editCues(h, move(1.1), 'drag-1');
    h = editCues(h, move(1.2), 'drag-1');
    h = editCues(h, move(1.3), 'drag-1');
    expect(h.past.length).toBe(1);
    h = stepCues(h, false);
    expect(h.current.find((x) => x.id === 'a')!.timestampSeconds).toBe(1);
    h = editCues(h, move(5), 'drag-2');
    h = editCues(h, move(6));
    expect(h.past.length).toBe(2);
  });
});
