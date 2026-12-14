import { AlertTriangle, Archive, CheckCircle2, Code2, Copy, Download, FileCode, Radio } from 'lucide-react';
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
}

export function ExportTab({ config, copiedType, copyToClipboard, downloadFile, exportBundle, handleDownloadLtcWav, handleExportUsbZip, isExportingZip, isGeneratingLtc, validationReport }: ExportTabProps) {
  return (
    <div>
      <div className="validation-grid">
        {validationReport.checks.map((chk) => (
          <div
            key={chk.id}
            className={`validation-item ${chk.passed ? 'passed' : 'failed'}`}
          >
            {chk.passed ? (
              <CheckCircle2 size={18} color="#10b981" style={{ flexShrink: 0, marginTop: 2 }} />
            ) : (
              <AlertTriangle size={18} color="#ef4444" style={{ flexShrink: 0, marginTop: 2 }} />
            )}
            <div>
              <div style={{ fontSize: '0.82rem', fontWeight: 700 }}>{chk.title}</div>
              <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', marginTop: '0.15rem' }}>
                {chk.details}
              </div>
            </div>
          </div>
        ))}
      </div>

      {exportBundle ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {/* Production Show Export Bundles Card */}
          <div
            style={{
              padding: '1rem 1.25rem',
              background: 'var(--bg-panel-elevated)',
              border: '1px solid var(--border-subtle)',
              borderRadius: '8px',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.75rem',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '0.75rem',
              }}
            >
              <div>
                <h3
                  style={{
                    fontSize: '0.98rem',
                    fontWeight: 700,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.45rem',
                  }}
                >
                  <Archive size={17} color="#fbbf24" />
                  grandMA3 USB & SMPTE LTC Audio Production Packages
                </h3>
                <p
                  style={{
                    fontSize: '0.78rem',
                    color: 'var(--text-secondary)',
                    marginTop: '0.2rem',
                  }}
                >
                  Download the complete ZIP structure ready for USB thumb drives, or synthesize a linear timecode WAV audio track.
                </p>
              </div>

              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-accent"
                  disabled={!exportBundle || isExportingZip}
                  onClick={handleExportUsbZip}
                  title="Package Macro XML, Timecode XML, Appearances, and Scripts into gma3_library USB format"
                >
                  <Archive size={15} />
                  {isExportingZip ? 'Building ZIP...' : 'Download grandMA3 USB ZIP (.zip)'}
                </button>

                <button
                  type="button"
                  className="btn"
                  disabled={isGeneratingLtc}
                  onClick={handleDownloadLtcWav}
                  title="Generate SMPTE 12M audio LTC timecode file matching song duration and frame rate"
                >
                  <Radio size={15} color="#06b6d4" />
                  {isGeneratingLtc ? 'Generating...' : `Download LTC Audio WAV (${config.frameRate} fps)`}
                </button>

                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    if (exportBundle) {
                      downloadFile(
                        exportBundle.macroXml,
                        `${exportBundle.macroName}_grandMA3_2.5.xml`
                      );
                    }
                  }}
                >
                  <Download size={14} />
                  Macro XML
                </button>

                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    if (exportBundle) {
                      downloadFile(
                        exportBundle.timecodeXml,
                        `${config.timecodeName}_Timecode_2.5.xml`
                      );
                    }
                  }}
                >
                  <FileCode size={14} />
                  Timecode XML
                </button>
              </div>
            </div>
          </div>
          <div>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: '0.45rem',
                flexWrap: 'wrap',
                gap: '0.5rem',
              }}
            >
              <h3 style={{ fontSize: '0.88rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                <Code2 size={16} color="#f59e0b" />
                grandMA3 2.5.x Macro XML (<code>{exportBundle.macroName}.xml</code> — {exportBundle.macroLines.length} MacroLines)
              </h3>
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => copyToClipboard(exportBundle.macroXml, 'macroXml')}
                >
                  <Copy size={13} />
                  {copiedType === 'macroXml' ? 'Copied XML!' : 'Copy Macro XML'}
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() =>
                    copyToClipboard(exportBundle.macroCommandText, 'cmdText')
                  }
                >
                  <Copy size={13} />
                  {copiedType === 'cmdText' ? 'Copied Commands!' : 'Copy Plain Commands'}
                </button>
              </div>
            </div>
            <pre className="code-preview">{exportBundle.macroXml}</pre>
          </div>

          <div>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: '0.45rem',
              }}
            >
              <h3 style={{ fontSize: '0.88rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                <FileCode size={16} color="#06b6d4" />
                Direct grandMA3 2.5.x Timecode Pool XML (<code>{config.timecodeName}_Timecode_2.5.xml</code>)
              </h3>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => copyToClipboard(exportBundle.timecodeXml, 'tcXml')}
              >
                <Copy size={13} />
                {copiedType === 'tcXml' ? 'Copied Timecode XML!' : 'Copy Timecode XML'}
              </button>
            </div>
            <pre className="code-preview">{exportBundle.timecodeXml}</pre>
          </div>
        </div>
      ) : (
        <div
          style={{
            padding: '1rem',
            borderRadius: '8px',
            background: 'rgba(239, 68, 68, 0.12)',
            border: '1px solid rgba(239, 68, 68, 0.4)',
            color: '#fca5a5',
            fontSize: '0.85rem',
          }}
        >
          <strong>Macro Generation Blocked by Validation Errors:</strong>
          <ul style={{ marginLeft: '1.25rem', marginTop: '0.4rem' }}>
            {validationReport.errors.map((err, i) => (
              <li key={i}>{err}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
