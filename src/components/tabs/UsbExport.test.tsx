// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { render, screen, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { UsbExport } from './UsbExport';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('requires a drive and explicit confirmation before sending the generated ZIP', async () => {
  const user = userEvent.setup();
  const blob = new Blob(['test']);
  const build = vi.fn(async () => blob);
  const fetcher = vi.fn()
    .mockResolvedValueOnce(Response.json({ drives: [{ id: 'test', root: 'X:/', label: 'Demo', free: 1024 }] }))
    .mockResolvedValueOnce(Response.json({ copied: 3, unchanged: 2 }));
  vi.stubGlobal('fetch', fetcher);
  HTMLDialogElement.prototype.showModal ??= function () { this.open = true; };
  render(<UsbExport build={build} disabled={false} pluginName="CueForge_Test.xml" />);
  await user.click(screen.getByRole('button', { name: 'Export to USB' }));
  const copy = screen.getByRole('button', { name: 'Copy to USB' });
  expect(copy).toBeDisabled();
  await user.selectOptions(screen.getByRole('combobox'), 'test');
  expect(build).not.toHaveBeenCalled();
  expect(fetcher).toHaveBeenCalledTimes(1);
  await user.click(copy);
  expect(await screen.findByText(/3 copied, 2 unchanged/)).toBeVisible();
  expect(fetcher).toHaveBeenLastCalledWith('/usb/copy', expect.objectContaining({
    body: blob, headers: expect.objectContaining({ 'X-CueForge-Drive': 'test' }),
  }));
});
