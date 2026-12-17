// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { App } from '../App';

/** The start screen, the project menu in the header and the timeline toolbar, driven through the real <App />. */

beforeAll(() => {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; };
  HTMLCanvasElement.prototype.getContext = (() => null) as unknown as HTMLCanvasElement['getContext'];
});

afterEach(() => cleanup());

const idle = () => waitFor(() => expect(document.querySelector('.app-shell')).toHaveAttribute('aria-busy', 'false'));

describe('Projects', () => {
  it('starts on the project list, creates a project, renames it and deletes it', async () => {
    const user = userEvent.setup();
    render(<App />);
    await idle();

    expect(screen.getByRole('heading', { name: 'Start your first show' })).toBeInTheDocument();
    await user.click(screen.getAllByRole('button', { name: 'New project' })[0]);
    expect(screen.queryByRole('button', { name: 'New project' })).toBeNull();
    expect(screen.getByLabelText('Song audio')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await user.click(screen.getAllByRole('button', { name: 'New project' })[0]);
    await user.type(screen.getByRole('textbox', { name: 'Name' }), 'Arena opener');
    await user.click(screen.getByRole('button', { name: 'Create project' }));
    await waitFor(() => expect(document.querySelector('.daw-shell')).toBeInTheDocument());
    await idle();

    // The open project's name is the menu in the header.
    const menuButton = screen.getByRole('button', { name: /Arena opener/ });
    await user.click(menuButton);
    await user.click(screen.getByRole('menuitem', { name: 'Rename' }));
    const nameField = screen.getByRole('textbox', { name: 'Project name' });
    await user.clear(nameField);
    await user.type(nameField, 'Arena opener v2');
    await user.click(screen.getByRole('button', { name: 'Save name' }));
    expect(screen.getByRole('button', { name: /Arena opener v2/ })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Arena opener v2/ }));
    await user.click(screen.getByRole('menuitem', { name: 'All projects' }));
    await idle();
    const list = await screen.findByRole('list', { name: 'Saved projects' });
    await waitFor(() => expect(within(list).getByText('Arena opener v2')).toBeInTheDocument());
    expect(within(list).getByText('Open now')).toBeInTheDocument();

    // Delete asks first, and the confirm button names the project.
    await user.click(within(list).getByRole('button', { name: 'Delete Arena opener v2' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Delete “Arena opener v2”');
    await user.click(screen.getByRole('button', { name: 'Delete Arena opener v2' }));
    await idle();
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Start your first show' })).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Back to project' })).not.toBeInTheDocument();
  });

  it('opens the demo as its own project and keeps the timeline tools on top', async () => {
    const user = userEvent.setup();
    render(<App />);
    await idle();
    await user.click(screen.getByRole('button', { name: /Open the demo|Demo show/ }));
    await waitFor(() => expect(document.querySelector('.daw-shell')).toBeInTheDocument());
    await idle();

    const toolbar = screen.getByRole('toolbar', { name: 'Timeline' });
    const snap = within(toolbar).getByRole('radiogroup', { name: 'Snap' });
    expect(within(snap).getByRole('radio', { name: 'Beat' })).toHaveAttribute('aria-checked', 'true');
    await user.click(within(snap).getByRole('radio', { name: 'Bar' }));
    expect(within(snap).getByRole('radio', { name: 'Bar' })).toHaveAttribute('aria-checked', 'true');

    // Shortcuts work even after a toolbar button kept the focus.
    within(toolbar).getByRole('radio', { name: 'Bar' }).focus();
    fireEvent.keyDown(document.body, { key: 's', code: 'KeyS' });
    expect(within(snap).getByRole('radio', { name: 'Off' })).toHaveAttribute('aria-checked', 'true');
    const grid = within(toolbar).getByRole('button', { name: 'Grid' });
    expect(grid).toHaveAttribute('aria-pressed', 'true');
    fireEvent.keyDown(document.body, { key: 'g', code: 'KeyG' });
    expect(grid).toHaveAttribute('aria-pressed', 'false');

    fireEvent.keyDown(document.body, { key: '?', code: 'Slash', shiftKey: true });
    expect(screen.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeInTheDocument();

    // Each track has its own header row next to its lane.
    expect(document.querySelectorAll('.daw-track-head')).toHaveLength(1);
    expect(document.querySelectorAll('.daw-lane-track')).toHaveLength(1);
  });
});
