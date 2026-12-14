import type { ReactNode } from 'react';
import { AlertTriangle, Archive, CheckCircle2, Code2, Copy, Download, FileCode, Radio } from 'lucide-react';
import { formatSecondsToSmpte } from '../../core/timecodeMath';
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
}

export function ExportTab({ config, copiedType, copyToClipboard, downloadFile, exportBundle, handleDownloadLtcWav, handleExportUsbZip, isExportingZip, isGeneratingLtc, validationReport, settings, cueCount }: ExportTabProps) {
  const failed = validationReport.checks.filter((chk) => !chk.passed);
  const passed = validationReport.checks.length - failed.length;
  const facts: [string, string][] = [
    ['Cues', String(cueCount)],
    ['Sequence', String(config.sequenceId)],
    ['Timecode', String(config.timecodeId)],
    ['Starts at', formatSecondsToSmpte(config.timecodeOffsetSeconds, config.frameRate)],
    ['Frame rate', `${config.frameRate} fps`],
    ['Events', config.executionMode === 'Go+' ? 'Go+' : 'Goto'],
  ];
  return (
    <div className="export-layout">
      <div className="export-main">
        <section className={`export-summary ${validationReport.isValid ? 'is-ready' : 'has-issues'}`} aria-labelledby="export-summary-title">
          <div className="export-status">
            {validationReport.isValid ? <CheckCircle2 size={20} aria-hidden="true" /> : <AlertTriangle size={20} aria-hidden="true" />}
            <div>
              <h3 id="export-summary-title">{validationReport.isValid ? 'Ready for grandMA3' : `${validationReport.errors.length} issue${validationReport.errors.length === 1 ? '' : 's'} to fix before exporting`}</h3>
              <p>{validationReport.isValid ? 'Copy the ZIP to a USB stick and import it on the console or onPC.' : 'Fix these in Review & edit or in the settings, then export.'}</p>
            </div>
          </div>
          <dl className="export-facts">
            {facts.map(([label, value]) => (
              <div key={label}><dt>{label}</dt><dd className="mono">{value}</dd></div>
            ))}
          </dl>
          {failed.length > 0 && (
            <ul className="export-issues">
              {failed.map((chk) => <li key={chk.id}><strong>{chk.title}</strong> {chk.details}</li>)}
            </ul>
          )}
          <div className="export-actions">
            <button type="button" className="btn btn-primary btn-lg" disabled={!exportBundle || isExportingZip} onClick={handleExportUsbZip}
              title="Macro, timecode, appearances and plugin in the grandMA3 USB folder layout">
              <Archive size={16} />
              {isExportingZip ? 'Building ZIP…' : 'Download grandMA3 USB ZIP'}
            </button>
            <button type="button" className="btn" disabled={isGeneratingLtc} onClick={handleDownloadLtcWav}
              title="SMPTE LTC audio track matching the song length and frame rate">
              <Radio size={15} />
              {isGeneratingLtc ? 'Generating…' : `LTC audio (${config.frameRate} fps WAV)`}
            </button>
          </div>
          {exportBundle && (
            <div className="export-files">
              <span>Single files</span>
              <button type="button" className="btn btn-sm" onClick={() => downloadFile(exportBundle.macroXml, `${exportBundle.macroName}_grandMA3_2.5.xml`)}>
                <Download size={13} />
                Macro XML
              </button>
              <button type="button" className="btn btn-sm" onClick={() => downloadFile(exportBundle.timecodeXml, exportBundle.timecodeFileName)}>
                <FileCode size={13} />
                Timecode XML
              </button>
            </div>
          )}
        </section>

        <details className="export-details">
          <summary>Checks · {passed} of {validationReport.checks.length} passed</summary>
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
        </details>

        {exportBundle && (
          <details className="export-details">
            <summary>XML preview</summary>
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
          </details>
        )}
      </div>
      {settings}
    </div>
  );
}
