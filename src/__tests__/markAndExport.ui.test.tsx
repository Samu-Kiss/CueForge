// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import JSZip from 'jszip';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';

/**
 * UI tests for the core "mark → export" flow: drop confirmed markers on the
 * timeline, then export them as grandMA3 files. They drive the real <App />
 * (demo show) in jsdom and inspect the files handed to the browser download.
 */

interface Download {
  filename: string;
  blob: Blob;
}

let downloads: Download[] = [];

function blobText(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });
}

function blobBytes(blob: Blob): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
}

beforeAll(() => {
  // Browser APIs jsdom does not provide.
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.open = false;
  };
  HTMLCanvasElement.prototype.getContext = (() => null) as unknown as HTMLCanvasElement['getContext'];
});

beforeEach(() => {
  localStorage.clear();
  downloads = [];
  const blobsByUrl = new Map<string, Blob>();
  let urlCount = 0;
  URL.createObjectURL = vi.fn((blob: Blob) => {
    const url = `blob:cueforge-test/${++urlCount}`;
    blobsByUrl.set(url, blob);
    return url;
  });
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    const blob = blobsByUrl.get(this.href);
    if (blob) downloads.push({ filename: this.download, blob });
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function renderApp() {
  render(<App />);
  await waitFor(() => expect(document.querySelector('.app-shell')).toHaveAttribute('aria-busy', 'false'));
  // With no saved project the start screen comes first; open the demo from there.
  const demo = screen.queryByRole('button', { name: 'Open the demo' });
  if (demo) {
    fireEvent.click(demo);
    await waitFor(() => expect(document.querySelector('.app-shell.daw-shell')).toHaveAttribute('aria-busy', 'false'));
  }
}

function invariantCounts() {
  const ribbon = screen.getByLabelText('Core Invariant Status');
  const read = (label: string) =>
    Number(within(ribbon).getByText(label).parentElement!.querySelector('strong')!.textContent);
  return { markers: read('Markers'), cues: read('Cues'), events: read('Events') };
}

function markerTab() {
  return screen.getByRole('tab', { name: /^Cues/ });
}

describe('Mark and export flow', () => {
  it('starts from the demo show with markers, cues and events in sync', async () => {
    await renderApp();
    const counts = invariantCounts();
    expect(counts.markers).toBeGreaterThan(0);
    expect(counts.cues).toBe(counts.markers);
    expect(counts.events).toBe(counts.markers);
    expect(screen.queryByText('In sync')).toBeNull();
    expect(screen.queryByText('Agent ready')).toBeNull();
  });

  it('adds a confirmed marker at the playhead with the Add marker button', async () => {
    const user = userEvent.setup();
    await renderApp();
    const before = invariantCounts();
    const tabCountBefore = Number(within(markerTab()).getByText(String(before.markers)).textContent);

    await user.click(screen.getByRole('button', { name: 'Add cue' }));

    const after = invariantCounts();
    expect(after.markers).toBe(before.markers + 1);
    expect(after.cues).toBe(before.cues + 1);
    expect(after.events).toBe(before.events + 1);
    expect(within(markerTab()).getByText(String(tabCountBefore + 1))).toBeInTheDocument();
    expect(screen.getAllByDisplayValue(`Structure Cue ${before.markers + 1}`).length).toBeGreaterThan(0);
  });

  it('renames a cue from its timeline flag and changes its type in the list', async () => {
    const user = userEvent.setup();
    await renderApp();
    await user.click(screen.getByRole('tab', { name: /^Export/ }));

    const flag = document.querySelector<HTMLElement>('.marker-pin-flag')!;
    fireEvent.doubleClick(flag);

    const name = screen.getByRole('textbox', { name: 'Name of cue 1' });
    await waitFor(() => expect(name).toHaveFocus());
    await user.clear(name);
    await user.type(name, 'House lights out');
    expect(name).toHaveValue('House lights out');
    expect(screen.getByRole('complementary', { name: 'Cue inspector' })).toHaveTextContent('Cue 1');

    await user.selectOptions(screen.getByRole('combobox', { name: 'Type of cue 1' }), 'Hit');
    expect(screen.getByRole('combobox', { name: 'Type of cue 1' })).toHaveValue('Hit');
  });

  it('edits the selected cue in the inspector', async () => {
    const user = userEvent.setup();
    await renderApp();
    const inspector = screen.getByRole('complementary', { name: 'Cue inspector' });
    expect(inspector).toHaveTextContent('Select a cue');

    await user.click(screen.getByRole('textbox', { name: 'Name of cue 2' }));
    const name = within(inspector).getByRole('textbox', { name: 'Name' });
    expect(name).toHaveValue((screen.getByRole('textbox', { name: 'Name of cue 2' }) as HTMLInputElement).value);

    await user.clear(name);
    await user.type(name, 'Strobe hit');
    expect(screen.getByRole('textbox', { name: 'Name of cue 2' })).toHaveValue('Strobe hit');
    await user.selectOptions(within(inspector).getByRole('combobox', { name: 'Type' }), 'Effect');
    expect(screen.getByRole('combobox', { name: 'Type of cue 2' })).toHaveValue('Effect');
  });

  it('adds a marker with the M keyboard shortcut', async () => {
    await renderApp();
    const before = invariantCounts();

    act(() => {
      fireEvent.keyDown(window, { key: 'm' });
    });

    expect(invariantCounts().markers).toBe(before.markers + 1);
    expect(invariantCounts().cues).toBe(before.cues + 1);
  });

  it('exports the grandMA3 macro and timecode XML including the new marker', async () => {
    const user = userEvent.setup();
    await renderApp();
    const { markers } = invariantCounts();
    const newLabel = `Structure Cue ${markers + 1}`;

    await user.click(screen.getByRole('button', { name: 'Add cue' }));
    await user.click(screen.getByRole('tab', { name: /^Export/ }));

    if (!screen.queryByRole('button', { name: 'Macro XML' })) await user.click(screen.getByRole('checkbox', { name: /Debug tools/ }));
    await user.click(screen.getByRole('button', { name: 'Macro XML' }));
    await user.click(screen.getByRole('button', { name: 'Timecode XML' }));

    expect(downloads.map((d) => d.filename)).toEqual([
      expect.stringMatching(/_grandMA3_2\.5\.xml$/),
      // Must match the file name the build macro imports (Import Timecode Library "...").
      expect.stringMatching(/^Timecode_\d+_.+\.xml$/),
    ]);
    const [macro, timecode] = await Promise.all(downloads.map((d) => blobText(d.blob)));
    expect(macro).toContain('<?xml');
    expect(macro).toContain(newLabel);
    expect(timecode).toContain('<?xml');
    expect(timecode).toContain(newLabel);
    // The downloaded macro is exactly what the preview shows.
    expect(document.querySelector('pre.code-preview')!.textContent).toBe(macro);
  });

  it('exports a grandMA3 USB ZIP containing the new marker', async () => {
    const user = userEvent.setup();
    await renderApp();
    const { markers } = invariantCounts();
    const newLabel = `Structure Cue ${markers + 1}`;

    await user.click(screen.getByRole('button', { name: 'Add cue' }));
    await user.click(screen.getByRole('tab', { name: /^Export/ }));
    await user.click(screen.getByRole('button', { name: /^Download ZIP/ }));

    await waitFor(() => expect(downloads).toHaveLength(1));
    expect(downloads[0].filename).toMatch(/_MA3_USB_Structure\.zip$/);

    const zip = await JSZip.loadAsync(await blobBytes(downloads[0].blob));
    const xmlFiles = Object.keys(zip.files).filter((name) => name.endsWith('.xml'));
    expect(xmlFiles.length).toBeGreaterThan(0);
    const contents = await Promise.all(xmlFiles.map((name) => zip.file(name)!.async('string')));
    expect(contents.some((xml) => xml.includes(newLabel))).toBe(true);
    expect(screen.getByRole('button', { name: /^Download ZIP/ })).toBeEnabled();
  });

  it('drops a marker from the cue list and the exported macro when its export is disabled', async () => {
    const user = userEvent.setup();
    await renderApp();
    const before = invariantCounts();
    const newLabel = `Structure Cue ${before.markers + 1}`;

    await user.click(screen.getByRole('button', { name: 'Add cue' }));
    expect(invariantCounts().cues).toBe(before.cues + 1);

    const row = screen.getByDisplayValue(newLabel).closest('tr')!;
    await user.click(within(row).getByTitle('Explicitly enable or disable export for this marker'));

    expect(within(row).getByRole('rowheader')).toHaveTextContent('— (Off)');
    expect(invariantCounts()).toEqual(before);

    await user.click(screen.getByRole('tab', { name: /^Export/ }));
    if (!screen.queryByRole('button', { name: 'Macro XML' })) await user.click(screen.getByRole('checkbox', { name: /Debug tools/ }));
    await user.click(screen.getByRole('button', { name: 'Macro XML' }));
    const macro = await blobText(downloads[0].blob);
    expect(macro).not.toContain(newLabel);
  });
});
