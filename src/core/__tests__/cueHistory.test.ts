import { expect, it } from 'vitest';
import { cueHistory, editCues, stepCues } from '../cueHistory';
import type { Marker } from '../../types/cueforge';
it('repairs repeated analysis cues while retaining edits and manual cues', () => {
  const m = { id: '1', timestampSeconds: 9.2, label: 'Verse', category: 'Structure',
    notes: 'Section from the song analysis.', origin: 'analysis' } as Marker;
  const h = cueHistory([m, {...m,id:'2'}, {...m,id:'3',origin:'manual'}, {...m,id:'4',timestampSeconds:9.475}]);
  expect(h.current.map(c => c.id)).toEqual(['1','3','4']);
  expect(stepCues(h,false).current).toHaveLength(4);
  const changed = editCues(editCues(h, [m]), []);
  const undo = stepCues(changed,false);
  expect(stepCues(undo,false).current).toEqual(h.current);
  expect(stepCues(undo,true).current).toEqual([]);
  expect(editCues(undo, []).future).toEqual([]);
});
