import { useRef, useState } from 'react';
import { Usb, RefreshCw } from 'lucide-react';

type Drive = { id: string; label: string; root: string; free: number };

async function request(path: string, drive?: Drive, body?: Blob) {
  const response = await fetch('/usb/' + path, {
    method: 'POST',
    headers: { 'X-CueForge-USB': '1', ...(drive && { 'X-CueForge-Drive': drive.id }) },
    body,
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'USB export failed.');
  return data;
}

export function UsbExport({ build, pluginName, disabled }: {
  build: () => Promise<Blob>; pluginName: string; disabled: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [drives, setDrives] = useState<Drive[]>([]);
  const [selected, select] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [done, setDone] = useState(false);
  const drive = drives.find(d => d.id === selected);

  async function refresh() {
    setBusy(true);
    setDone(false);
    setDrives([]);
    select('');
    setMessage('Looking for removable drives…');
    try {
      const { drives } = await request('drives');
      setMessage(drives.length ? '' : 'No removable drive found. Connect a USB drive and refresh.');
      setDrives(drives);
    } catch {
      setMessage('USB export needs the Windows launcher. Restart CueForge.bat or download the ZIP.');
    } finally { setBusy(false); }
  }

  async function copy() {
    if (!drive || busy || disabled) return;
    setBusy(true);
    setMessage('Copying and verifying files. Keep the drive connected.');
    try {
      const { copied, unchanged } = await request('copy', drive, await build());
      setDone(true);
      setMessage('Verified on ' + drive.root + ' · ' + copied + ' copied, ' + unchanged + ' unchanged. Eject the drive in Windows before unplugging.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not verify the copy. Check the drive.');
    } finally { setBusy(false); }
  }

  return <>
    <button className="btn" type="button" disabled={disabled || busy} onClick={() => {
      dialog.current?.showModal();
      void refresh();
    }}><Usb size={16}/>Export to USB</button>
    <dialog ref={dialog} className="usb-dialog" aria-label="Export to USB"
      onCancel={e => { if (busy && drive) e.preventDefault(); }}>
      <h3>Export to USB</h3>
      {!done && <div className="usb-picker">
        <select aria-label="Removable drive" disabled={busy || !drives.length}
          value={selected} onChange={e => { select(e.target.value); setMessage(''); }}>
          <option value="">Choose a removable drive</option>
          {drives.map(d => <option key={d.id} value={d.id}>
            {d.root} {d.label} · {(d.free / 1073741824).toFixed(2)} GB free
          </option>)}
        </select>
        <button className="btn" type="button" disabled={busy} onClick={refresh} aria-label="Refresh drives"><RefreshCw size={15}/></button>
      </div>}
      {drive && <p>Destination <code>{drive.root}grandMA3\gma3_library</code></p>}
      <p>{done ? 'Import this plugin in grandMA3' : 'Plugin'} <code>{pluginName}</code></p>
      {!done && <p>Only library files are copied. No formatting or overwriting. The plugin must still be imported in grandMA3.</p>}
      <p role="status">{message}</p>
      <footer>
        <button type="button" className="btn" disabled={busy && !!drive} onClick={() => dialog.current?.close()}>{done ? 'Done' : 'Cancel'}</button>
        {!done && <button type="button" className="btn btn-primary" disabled={!drive || busy || disabled} onClick={copy}>Copy to USB</button>}
      </footer>
    </dialog>
  </>;
}
