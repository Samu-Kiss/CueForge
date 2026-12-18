import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, Archive, CheckCircle2, Code2, Copy, Download, FileCode, HelpCircle, Radio } from 'lucide-react';
import { Ma3ExportBundle } from '../../core/ma3Exporter';
import { ExportValidationReport } from '../../types/cueforge';
import { ExportConfiguration } from '../../types/cueforge';

export interface ExportTabProps {
  config: ExportConfiguration;
  copiedType: string | null;
  copyToClipboard: (text: string, label: string) => Promise<void>;
  downloadFile: (content: string, filename: string, mime?: string) => void;
  exportBundle: Ma3ExportBundle | null;
  handleDownloadLtcWav: () => void;
  handleExportUsbZip: () => Promise<void>;
  isExportingZip: boolean;
  isGeneratingLtc: boolean;
  validationReport: ExportValidationReport;
  /** grandMA3 settings, shown beside the summary. */
  settings?: ReactNode;
  cueCount: number;
  /** What the ZIP builds besides the Sequence, which is always there. */
  includeCueAppearances: boolean;
  setIncludeCueAppearances: (on: boolean) => void;
  includeTimecode: boolean;
  setIncludeTimecode: (on: boolean) => void;
}

const ADVANCED_KEY = 'cueforge.exportAdvanced';

/** Small "?" button that explains where the downloaded ZIP goes. */
function ImportHelp({ pluginName }: { pluginName: string }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => { if (!rootRef.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('pointerdown', onPointer);
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('pointerdown', onPointer); window.removeEventListener('keydown', onKey); };
  }, [open]);
  return (
    <div className="help-tip" ref={rootRef}>
      <button type="button" className="help-tip-btn" aria-expanded={open} aria-label="How to import the ZIP" title="How to import the ZIP" onClick={() => setOpen((v) => !v)}>
        <HelpCircle size={16} aria-hidden="true" />
      </button>
      {open && (
        <div className="help-tip-panel" role="dialog" aria-label="How to import the ZIP">
          <p className="help-tip-title">How to import the ZIP</p>
          <ol>
            <li>
              Unzip it. Inside is a <code>gma3_library</code> folder.
            </li>
            <li>
              Copy that folder over the existing one:
              <ul>
                <li><strong>onPC (Windows):</strong> into <code>C:\ProgramData\MALightingTechnology</code></li>
                <li><strong>onPC (macOS):</strong> into <code>~/MALightingTechnology</code></li>
                <li><strong>Console:</strong> into the <code>grandMA3</code> folder of the USB stick</li>
              </ul>
              Let it merge: it only adds files.
            </li>
            <li>
              In grandMA3, import <code>{pluginName}</code> into a free Plugin slot and tap it. It builds what you chose to export, and asks before using a busy slot.
            </li>
          </ol>
        </div>
      )}
    </div>
  );
}

export function ExportTab({ config, copiedType, copyToClipboard, downloadFile, exportBundle, handleDownloadLtcWav, handleExportUsbZip, isExportingZip, isGeneratingLtc, validationReport, settings, cueCount, includeCueAppearances, setIncludeCueAppearances, includeTimecode, setIncludeTimecode }: ExportTabProps) {
  const failed = validationReport.checks.filter((chk) => !chk.passed);
  const passed = validationReport.checks.length - failed.length;
  const [advanced, setAdvanced] = useState(() => {
    try { return localStorage.getItem(ADVANCED_KEY) === '1'; } catch { return false; }
  });
  const toggleAdvanced = (on: boolean) => {
    setAdvanced(on);
    try { localStorage.setItem(ADVANCED_KEY, on ? '1' : '0'); } catch { /* private mode */ }
  };
  const pluginName = `CueForge_${config.songTitle.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
  return (
    <div className="export-layout export-simple">
      <section className={`export-bar ${validationReport.isValid ? 'is-ready' : 'has-issues'}`} aria-labelledby="export-summary-title">
        <div className="export-status">
          {validationReport.isValid ? <CheckCircle2 size={20} aria-hidden="true" /> : <AlertTriangle size={20} aria-hidden="true" />}
          <div>
            <h3 id="export-summary-title">{validationReport.isValid ? `Ready for grandMA3 · ${cueCount} cues` : `${failed.length} issue${failed.length === 1 ? '' : 's'} to fix before exporting`}</h3>
            {!validationReport.isValid && <p>Fix these in Review & edit or in the settings below.</p>}
          </div>
        </div>
        <div className="export-actions">
          <button type="button" className="btn btn-primary btn-lg" disabled={!exportBundle || isExportingZip} onClick={handleExportUsbZip}
            title="Everything grandMA3 needs, in its gma3_library folder layout">
            <Archive size={16} />
            {isExportingZip ? 'Building ZIP…' : 'Download ZIP'}
          </button>
          <ImportHelp pluginName={pluginName} />
          <button type="button" className="btn" disabled={isGeneratingLtc} onClick={handleDownloadLtcWav}
            title="SMPTE LTC audio track matching the song length and frame rate">
            <Radio size={15} />
            {isGeneratingLtc ? 'Generating…' : `LTC audio (${config.frameRate} fps)`}
          </button>
        </div>
        <fieldset className="export-contents">
          <legend>Export</legend>
          <label title="Always exported: the cues with their names, fades and notes, without lighting values">
            <input type="checkbox" checked disabled />
            Sequence ({cueCount} empty cues)
          </label>
          <label title="One Appearance per section or cue type, assigned to each cue">
            <input type="checkbox" checked={includeCueAppearances} onChange={(e) => setIncludeCueAppearances(e.target.checked)} />
            Appearances
          </label>
          <label title={`Timecode show ${config.timecodeId} with one event per cue`}>
            <input type="checkbox" checked={includeTimecode} onChange={(e) => setIncludeTimecode(e.target.checked)} />
            Timecode show
          </label>
        </fieldset>
        {failed.length > 0 && (
          <ul className="export-issues">
            {failed.map((chk) => <li key={chk.id}><strong>{chk.title}</strong> {chk.details}</li>)}
          </ul>
        )}
      </section>

      {settings}

      <label className="export-advanced-toggle">
        <input type="checkbox" checked={advanced} onChange={(e) => toggleAdvanced(e.target.checked)} />
        Debug tools: checks, single files and XML
      </label>

      {advanced && (
        <section className="export-debug" aria-label="Debug tools">
          {exportBundle && (
            <div className="export-files">
              <span>Single files</span>
              <button type="button" className="btn btn-sm" onClick={() => downloadFile(exportBundle.macroXml, `${exportBundle.macroName}_grandMA3_2.5.xml`)}>
                <Download size={13} />
                Macro XML
              </button>
              <button type="button" className="btn btn-sm" disabled={!includeTimecode} onClick={() => downloadFile(exportBundle.timecodeXml, exportBundle.timecodeFileName)}>
                <FileCode size={13} />
                Timecode XML
              </button>
            </div>
          )}
          <h4 className="export-debug-title">Checks · {passed} of {validationReport.checks.length} passed</h4>
          <div className="validation-grid">
            {validationReport.checks.map((chk) => (
              <div key={chk.id} className={`validation-item ${chk.passed ? 'passed' : 'failed'}`}>
                {chk.passed ? <CheckCircle2 size={16} className="check-icon" /> : <AlertTriangle size={16} className="check-icon" />}
                <div>
                  <div className="validation-title">{chk.title}</div>
                  <div className="validation-text">{chk.details}</div>
                </div>
              </div>
            ))}
          </div>
          {exportBundle && (
            <>
              <div className="export-preview-head">
                <h4><Code2 size={14} /> Macro <code>{exportBundle.macroName}</code> · {exportBundle.macroLines.length} lines</h4>
                <button type="button" className="btn btn-sm" onClick={() => copyToClipboard(exportBundle.macroXml, 'macroXml')}>
                  <Copy size={13} />
                  {copiedType === 'macroXml' ? 'Copied' : 'Copy XML'}
                </button>
                <button type="button" className="btn btn-sm" onClick={() => copyToClipboard(exportBundle.macroCommandText, 'cmdText')}>
                  <Copy size={13} />
                  {copiedType === 'cmdText' ? 'Copied' : 'Copy commands'}
                </button>
              </div>
              <pre className="code-preview">{exportBundle.macroXml}</pre>
              <div className="export-preview-head">
                <h4><FileCode size={14} /> Timecode <code>{exportBundle.timecodeFileName}</code></h4>
                <button type="button" className="btn btn-sm" onClick={() => copyToClipboard(exportBundle.timecodeXml, 'tcXml')}>
                  <Copy size={13} />
                  {copiedType === 'tcXml' ? 'Copied' : 'Copy XML'}
                </button>
              </div>
              <pre className="code-preview">{exportBundle.timecodeXml}</pre>
            </>
          )}
        </section>
      )}
    </div>
  );
}
