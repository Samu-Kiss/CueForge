// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import JSZip from 'jszip';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { readLibraryProject } from '../core/projectLibrary';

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



async function downloadPlugin(user: ReturnType<typeof userEvent.setup>) {
  const count = downloads.length;
  await user.click(screen.getByRole('button', { name: 'Download ZIP' }));
  await waitFor(() => expect(downloads).toHaveLength(count + 1));
  const zip = await JSZip.loadAsync(await blobBytes(downloads[count].blob));
  expect(Object.keys(zip.files).some(path => path.includes('/macros/') || path.endsWith('.cmd'))).toBe(false);
  return zip.file(/plugins\/.*\.lua$/)[0].async('string');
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

    await user.click(screen.getByRole('button', { name: 'Add cue' }));

    const after = invariantCounts();
    expect(after.markers).toBe(before.markers + 1);
    expect(after.cues).toBe(before.cues + 1);
    expect(after.events).toBe(before.events + 1);
    expect(screen.getByRole('tab', { name: /^Review & edit/ })).toHaveTextContent(after.cues + ' cues');
    expect(screen.getAllByDisplayValue(`Structure Cue ${before.markers + 1}`).length).toBeGreaterThan(0);
  });

  it('renames a cue in place on its timeline flag without leaving the current step', async () => {
    const user = userEvent.setup();
    await renderApp();
    await user.click(screen.getByRole('tab', { name: /^Export/ }));

    const flag = document.querySelector<HTMLElement>('.marker-pin-flag')!;
    fireEvent.doubleClick(flag);

    const name = within(flag).getByRole('textbox');
    await waitFor(() => expect(name).toHaveFocus());
    await user.clear(name);
    await user.type(name, 'Kick Pulse{Enter}');

    expect(screen.getByRole('tab', { name: /^Export/ })).toHaveAttribute('aria-selected', 'true');
    expect(within(flag).queryByRole('textbox')).toBeNull();
    expect(flag).toHaveTextContent('Kick Pulse');

    // Escape leaves the name as it was.
    fireEvent.doubleClick(flag);
    const again = within(flag).getByRole('textbox');
    await user.clear(again);
    await user.type(again, 'Nope{Escape}');
    expect(flag).toHaveTextContent('Kick Pulse');
  });

  it('opens a right-click menu on a cue flag to rename, jump or delete it', async () => {
    const user = userEvent.setup();
    await renderApp();
    const before = invariantCounts();
    const flag = document.querySelector<HTMLElement>('.marker-pin-flag')!;

    fireEvent.contextMenu(flag, { clientX: 200, clientY: 200 });
    const menu = screen.getByRole('menu');
    expect(within(menu).getByRole('menuitem', { name: /Restore analysis name/ })).toBeDisabled();
    await user.click(within(menu).getByRole('menuitem', { name: /Rename/ }));
    expect(screen.queryByRole('menu')).toBeNull();
    expect(within(flag).getByRole('textbox')).toBeInTheDocument();
    await user.keyboard('{Escape}');

    fireEvent.contextMenu(flag, { clientX: 200, clientY: 200 });
    await user.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: /Delete/ }));
    expect(invariantCounts().markers).toBe(before.markers - 1);
  });

  it('changes a cue type in the list', async () => {
    const user = userEvent.setup();
    await renderApp();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Type of cue 1' }), 'Hit');
    expect(screen.getByRole('combobox', { name: 'Type of cue 1' })).toHaveValue('Hit');
  });

  it('keeps a multiline note with the cue across views and lets the user clear it', async () => {
    const user = userEvent.setup();
    await renderApp();
    const note = () => screen.getByRole('textbox', { name: 'Note for cue 2' });
    const before = invariantCounts();
    await user.clear(note());
    await user.type(note(), 'Wash azul{Enter}Mover al puente');
    await user.click(screen.getByRole('tab', { name: /^Analyze/ }));
    await user.click(screen.getByRole('tab', { name: /^Review & edit/ }));
    expect(note()).toHaveValue('Wash azul\nMover al puente');
    expect(invariantCounts()).toEqual(before);
    await user.clear(note());
    expect(note()).toHaveValue('');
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

  it('exports the grandMA3 plugin and timecode XML including the new marker', async () => {
    const user = userEvent.setup();
    await renderApp();
    const { markers } = invariantCounts();
    const newLabel = `Structure Cue ${markers + 1}`;

    await user.click(screen.getByRole('button', { name: 'Add cue' }));
    await user.type(screen.getByRole('textbox', { name: 'Note for cue 1' }), 'Wash azul lento');
    await user.click(screen.getByRole('tab', { name: /^Export/ }));

    const plugin = await downloadPlugin(user);
    expect(plugin).toContain(newLabel);
    expect(plugin).toContain('Wash azul lento');
    expect(screen.queryByText('Advanced options')).toBeNull();
    const debug = screen.getByRole('checkbox', { name: /Debug tools/ });
    if (!(debug as HTMLInputElement).checked) await user.click(debug);
    expect(screen.queryByText(/Macro XML|Include build macro|Macro ID/)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Timecode XML' }));
    expect(downloads[1].filename).toMatch(/^Timecode_\d+_.+\.xml$/);
    const timecode = await blobText(downloads[1].blob);
    expect(timecode).toContain('<?xml');
    expect(timecode).toContain(newLabel);
    expect(document.querySelector('pre.code-preview')!.textContent).toBe(timecode);
  });

  it('exports cue names in capitals when that option is on, keeping the typed names', async () => {
    const user = userEvent.setup();
    await renderApp();
    const { markers } = invariantCounts();
    const typed = `Structure Cue ${markers + 1}`;
    await user.click(screen.getByRole('button', { name: 'Add cue' }));
    await user.click(screen.getByRole('tab', { name: /^Export/ }));
    await user.click(screen.getByRole('checkbox', { name: 'Uppercase cue names' }));
    const plugin = await downloadPlugin(user);
    expect(plugin).toContain(typed.toUpperCase());
    expect(plugin).not.toContain(typed);
    await user.click(screen.getByRole('tab', { name: /^Review & edit/ }));
    expect(screen.getAllByDisplayValue(typed).length).toBeGreaterThan(0);
  });

  it('keeps shortcuts working after clicking a checkbox, and Space does not toggle it', async () => {
    const user = userEvent.setup();
    await renderApp();
    const before = invariantCounts();
    const box = screen.getAllByRole('checkbox', { name: /Select marker/ })[0];
    await user.click(box);
    expect(box).toBeChecked();
    expect(box).toHaveFocus();
    await user.keyboard('m');
    expect(invariantCounts().markers).toBe(before.markers + 1);
    await user.keyboard(' ');
    expect(box).toBeChecked();
  });

  it('moves the playhead to the start and end of the song with Home and End, also from a checkbox', async () => {
    const user = userEvent.setup();
    await renderApp();
    const timecode = () => screen.getByLabelText('Timecode').textContent;
    const start = timecode();
    await user.click(screen.getAllByRole('checkbox', { name: /Select marker/ })[0]);
    await user.keyboard('{End}');
    const end = timecode();
    expect(end).not.toBe(start);
    await user.keyboard('{Home}');
    expect(timecode()).toBe(start);
    await user.keyboard('{End}');
    expect(timecode()).toBe(end);
    // Typing in a name field keeps Home and End for the text cursor.
    const name = screen.getByRole('textbox', { name: 'Name of cue 1' });
    await user.click(name);
    await user.keyboard('{Home}');
    expect(timecode()).toBe(end);
  });

  it('saves with Ctrl+S, even while a cue name is being typed, without the browser save dialog', async () => {
    const user = userEvent.setup();
    await renderApp();
    const flag = document.querySelector<HTMLElement>('.marker-pin-flag')!;
    fireEvent.doubleClick(flag);
    const name = within(flag).getByRole('textbox');
    await user.clear(name);
    await user.type(name, 'Snare Hit');

    const notCancelled = fireEvent.keyDown(name, { key: 's', code: 'KeyS', ctrlKey: true });
    expect(notCancelled).toBe(false);
    await waitFor(() => expect(screen.getByText('Saved')).toBeInTheDocument());
    expect(flag).toHaveTextContent('Snare Hit');
    const saved = await readLibraryProject();
    expect(saved?.project.markers.some((m) => m.label === 'Snare Hit')).toBe(true);
  });

  it('zooms the timeline with Ctrl + wheel anywhere over it, without a click first, and leaves the page alone elsewhere', async () => {
    await renderApp();
    const zoom = () => document.querySelector('.daw-zoom-value')!.textContent;
    const before = zoom();
    const lane = document.querySelector('.daw-timeline .daw-lane')!;
    const overTimeline = new WheelEvent('wheel', { deltaY: -100, ctrlKey: true, bubbles: true, cancelable: true });
    act(() => { lane.dispatchEvent(overTimeline); });
    expect(overTimeline.defaultPrevented).toBe(true);
    await waitFor(() => expect(zoom()).not.toBe(before));

    const outside = new WheelEvent('wheel', { deltaY: -100, ctrlKey: true, bubbles: true, cancelable: true });
    act(() => { document.querySelector('.cue-summary')!.dispatchEvent(outside); });
    expect(outside.defaultPrevented).toBe(false);
  });

  it('shows the cue that fired and the next one above the list', async () => {
    await renderApp();
    const strip = document.querySelector('.live-cue-strip')!;
    expect(strip).toHaveTextContent(/Next/);
    act(() => { fireEvent.keyDown(window, { key: 'End', code: 'End' }); });
    expect(strip).toHaveTextContent(/End of the song/);
    expect(document.querySelector('tr[data-live]')).not.toBeNull();
  });

  it('keeps the name field open after choosing Rename from a focused flag\'s menu', async () => {
    await renderApp();
    const flag = document.querySelector<HTMLElement>('.marker-pin-flag')!;
    flag.focus();
    fireEvent.contextMenu(flag);
    fireEvent.click(await screen.findByRole('menuitem', { name: /Rename/ }));
    await new Promise((r) => setTimeout(r, 0));
    const field = document.querySelector<HTMLInputElement>('.marker-pin-rename');
    expect(field).not.toBeNull();
    expect(document.activeElement).toBe(field);
  });

  it('copies a cue with Ctrl+C and pastes it at the playhead with Ctrl+V, undoable, without touching text copy in fields', async () => {
    const user = userEvent.setup();
    await renderApp();
    const before = invariantCounts();
    const flag = document.querySelector<HTMLElement>('.marker-pin-flag')!;
    const name = flag.textContent!.replace(/^Q\d+: /, '');
    fireEvent.click(flag);
    await user.keyboard('{Control>}c{/Control}');
    await user.keyboard('{End}');
    await user.keyboard('{Control>}v{/Control}');
    expect(invariantCounts().markers).toBe(before.markers + 1);
    expect(screen.getAllByDisplayValue(`${name} 2`).length).toBeGreaterThan(0);

    await user.keyboard('{Control>}z{/Control}');
    expect(invariantCounts().markers).toBe(before.markers);

    // In a name field Ctrl+C / Ctrl+V are the text's.
    const field = screen.getByRole('textbox', { name: 'Name of cue 1' });
    await user.click(field);
    await user.keyboard('{Control>}v{/Control}');
    expect(invariantCounts().markers).toBe(before.markers);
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

  it('drops a marker from the cue list and the exported plugin when its export is disabled', async () => {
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
    const plugin = await downloadPlugin(user);
    expect(plugin).not.toContain(newLabel);
  });
});

it('selects all cues, deletes them and restores synchronized events through undo and redo', async () => {
  await renderApp();
  const initial = invariantCounts();
  expect(initial.markers).toBeGreaterThan(0);
  const shortcut = (key: string) => fireEvent.keyDown(document.body, {
    key, ctrlKey: key !== 'Delete', code: key === 'Delete' ? key : 'Key' + key.toUpperCase(),
  });
  shortcut('a');
  expect(document.querySelector('.cue-selection')).toHaveTextContent(initial.markers + ' selected');
  shortcut('Delete');
  const empty = { markers: 0, cues: 0, events: 0 };
  expect(invariantCounts()).toEqual(empty);
  shortcut('z');
  expect(invariantCounts()).toEqual(initial);
  shortcut('y');
  expect(invariantCounts()).toEqual(empty);
  shortcut('z');
  expect(invariantCounts()).toEqual(initial);
});

it('switches between all four workflow steps without losing edits and resets timeline zoom', async () => {
  await renderApp();
  fireEvent.click(screen.getByRole('button', { name: 'Add cue' }));
  const edited = invariantCounts();
  for (const name of [/^Import/, /^Analyze/, /^Review & edit/, /^Export/, /^Review & edit/]) {
    fireEvent.click(screen.getByRole('tab', { name }));
    expect(screen.getByRole('tab', { name })).toHaveAttribute('aria-selected', 'true');
    expect(invariantCounts()).toEqual(edited);
  }
  const fit = screen.getByRole('button', {name:'Fit'});
  fireEvent.click(screen.getByRole('button', {name:'Zoom in'}));
  expect(fit).toBeEnabled();
  fireEvent.click(fit);
  expect(fit).toBeDisabled();
});

it('keeps step controls accessible after resizing and restores the preferred timeline height', async () => {
  const original = window.innerHeight;
  try {
    await renderApp();
    const splitter = screen.getByRole('separator', {name:'Resize timeline'});
    const preferred = splitter.getAttribute('aria-valuenow');
    window.innerHeight = 630;
    fireEvent(window, new Event('resize'));
    expect(splitter).toHaveAttribute('aria-valuenow','330');
    window.innerHeight = original;
    fireEvent(window, new Event('resize'));
    expect(splitter).toHaveAttribute('aria-valuenow',preferred);
  } finally {
    window.innerHeight = original;
  }
});

it('edits fade and delay directly in the cue list and cancels a draft with Escape', async () => {
  const user = userEvent.setup();
  await renderApp();
  for (const [field, seconds] of [['Fade', '1.25'], ['Delay', '0.35']]) {
    const input = screen.getByRole('spinbutton', {name: field + ' seconds for cue 1'});
    await user.clear(input);
    await user.type(input, seconds);
    if (field === 'Fade') await user.keyboard('{Enter}');
    else await user.tab();
    expect(input).toHaveValue(Number(seconds));
    await user.clear(input);
    await user.type(input, '7{Escape}');
    await user.tab();
    expect(input).toHaveValue(Number(seconds));
  }
});

it('keeps ZIP contents, settings and exported files aligned for a sequence-only show', async () => {
  const user = userEvent.setup();
  await renderApp();
  await user.click(screen.getByRole('tab', { name: /^Export/ }));
  const timecode = screen.getByRole('checkbox', { name: 'Timecode show' });
  const colors = screen.getByRole('checkbox', { name: 'Appearances' });
  if (!(timecode as HTMLInputElement).checked) await user.click(timecode);
  if (!(colors as HTMLInputElement).checked) await user.click(colors);
  const id = screen.getByLabelText('Timecode ID');
  const original = (id as HTMLInputElement).value;
  await user.click(timecode);
  await user.click(colors);
  expect(screen.queryByLabelText('Timecode ID')).toBeNull();
  expect(screen.queryByLabelText('First appearance ID')).toBeNull();
  expect(screen.getByLabelText('Uppercase cue names')).toBeEnabled();
  expect(screen.getByRole('button', { name: 'LTC WAV' })).toBeEnabled();
  await user.click(screen.getByRole('button', { name: 'How to import the ZIP' }));
  expect(screen.getByRole('dialog', { name: 'How to import the ZIP' })).toHaveTextContent(/CueForge_.*.xml/);
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('dialog')).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Download ZIP' }));
  await waitFor(() => expect(downloads).toHaveLength(1));
  const zip = await JSZip.loadAsync(await blobBytes(downloads[0].blob));
  const paths = Object.keys(zip.files);
  expect(paths.some(path => path.endsWith('.lua'))).toBe(true);
  expect(paths.some(path => path.includes('/timecodes/'))).toBe(false);
  expect(paths.some(path => path.includes('/macros/'))).toBe(false);
  await user.click(timecode);
  await user.click(colors);
  expect((screen.getByLabelText('Timecode ID') as HTMLInputElement).value).toBe(original);
});
