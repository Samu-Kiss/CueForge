// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ChartEditor } from '../ChartEditor';
import type { ParsedChart } from '../../../core/chart/chartParser';

const chart: ParsedChart = { title: 'Grande Eres', key: 'Ab', bpm: 72, sections: [
  { name: 'Intro', label: 'Intro', kind: 'Intro', repeats: 1, chords: 4, lyrics: [], reference: false },
  { name: 'Cambio de tono', label: 'Key change', kind: 'Instrumental', repeats: 1, chords: 0, lyrics: [], reference: false },
  { name: 'Coro', label: 'Chorus', kind: 'Chorus', repeats: 1, chords: 8, lyrics: [], reference: false },
] };

describe('ChartEditor', () => {
  afterEach(cleanup);

  it('corrects names, repeats, bars, key changes and the order, then applies', async () => {
    const user = userEvent.setup();
    const onApply = vi.fn();
    render(<ChartEditor chart={chart} onApply={onApply} onCancel={() => {}} />);

    // A key-change line read as a section: delete it and put the change on the chorus.
    await user.click(screen.getByRole('button', { name: 'Delete section 2' }));
    await user.type(screen.getByRole('textbox', { name: 'Section 2 key change' }), 'Bb');
    const times = screen.getByRole('spinbutton', { name: 'Section 2 times played' });
    await user.clear(times); await user.type(times, '2');
    await user.type(screen.getByRole('spinbutton', { name: 'Section 1 bars' }), '4');
    const name = screen.getByRole('textbox', { name: 'Section 2 name' });
    await user.clear(name); await user.type(name, 'Final Chorus');
    await user.click(screen.getByRole('button', { name: /Add section/ }));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Section 3 type' }), 'Outro');
    await user.click(screen.getByRole('button', { name: 'Move section 3 up' }));
    await user.click(screen.getByRole('button', { name: 'Apply chart' }));

    const applied: ParsedChart = onApply.mock.calls[0][0];
    expect(applied.title).toBe('Grande Eres');
    expect(applied.sections.map((s) => [s.label, s.kind, s.repeats, s.bars, s.keyChange])).toEqual([
      ['Intro', 'Intro', 1, 4, undefined],
      ['Verse', 'Outro', 1, undefined, undefined],
      ['Final Chorus', 'Chorus', 2, undefined, 'Bb'],
    ]);
    // The original chart is untouched until it is applied.
    expect(chart.sections).toHaveLength(3);
  });

  it('will not apply a section without a name', async () => {
    const user = userEvent.setup();
    render(<ChartEditor chart={chart} onApply={() => {}} onCancel={() => {}} />);
    await user.clear(screen.getByRole('textbox', { name: 'Section 1 name' }));
    expect(screen.getByRole('button', { name: 'Apply chart' })).toBeDisabled();
  });
});
