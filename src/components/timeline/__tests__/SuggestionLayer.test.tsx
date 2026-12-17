// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SuggestionLayer } from '../SuggestionLayer';

const viewport = { startSeconds: 0, visibleDurationSeconds: 60, zoomFactor: 1 } as never;

describe('section menu', () => {
  afterEach(cleanup);

  it('does not rename a section to Intro when Space is pressed with the menu open', () => {
    const onRename = vi.fn();
    render(<SuggestionLayer sections={[{ start: 0, end: 20, label: 'Intro' }, { start: 20, end: 40, label: 'Verse 1' }] as never}
      suggestions={[]} viewport={viewport} onConfirm={() => {}} onDismiss={() => {}} onSeek={() => {}} onRename={onRename} />);
    fireEvent.click(screen.getByText('Verse 1'));
    const menu = screen.getByRole('menu');
    // "Verse 1" is not one of the menu's names, so no name gets focus (Space would press it).
    expect(menu).toHaveFocus();
    fireEvent.keyDown(window, { key: ' ', code: 'Space' });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(onRename).not.toHaveBeenCalled();
  });
});
