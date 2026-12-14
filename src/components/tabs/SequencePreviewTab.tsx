import { CompiledShow } from '../../types/cueforge';
import { ExportConfiguration } from '../../types/cueforge';

export interface SequencePreviewTabProps {
  compiledShow: CompiledShow;
  config: ExportConfiguration;
}

export function SequencePreviewTab({ compiledShow, config }: SequencePreviewTabProps) {
  return (
    <div>
      <div
        style={{
          marginBottom: '0.8rem',
          padding: '0.75rem 1rem',
          borderRadius: '8px',
          background: 'var(--bg-panel-elevated)',
          border: '1px solid var(--border-subtle)',
          display: 'flex',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '0.75rem',
          fontSize: '0.8rem',
        }}
      >
        <div>
          <strong>Target Sequence:</strong> Sequence {config.sequenceId} ("{config.sequenceName}") —{' '}
          {compiledShow.cues.length} Placeholder Cues (TrigType = <code>Go</code>)
        </div>
        <div>
          <strong>Target Timecode Show:</strong> Timecode {config.timecodeId} ("{config.timecodeName}") —{' '}
          TrackGroup 1 → Track 1 → CmdSubTrack ({compiledShow.events.length} Events)
        </div>
      </div>

      <div
        tabIndex={0}
        role="region"
        aria-labelledby="preview-table-caption"
        className="table-wrapper"
      >
        <table className="cue-table">
          <caption id="preview-table-caption">
            Synchronized grandMA3 Sequence Cues and Timecode Events Preview
          </caption>
          <thead>
            <tr>
              <th>Cue #</th>
              <th>Cue Name (Marker Label)</th>
              <th>Category</th>
              <th>TrigType</th>
              <th>CueFade / Delay</th>
              <th>TC Event #</th>
              <th>Token & Explicit Destination</th>
              <th>Relative Time</th>
              <th>Final Absolute SMPTE ({config.frameRate} fps)</th>
            </tr>
          </thead>
          <tbody>
            {compiledShow.cues.map((cue, idx) => {
              const ev = compiledShow.events[idx];
              return (
                <tr key={cue.sourceMarkerId}>
                  <th scope="row" className="mono">
                    Cue {cue.cueNumber}
                  </th>
                  <td style={{ fontWeight: 600 }}>{cue.name}</td>
                  <td>
                    <span className={`cat-badge cat-${cue.category}`}>
                      {cue.category}
                    </span>
                  </td>
                  <td className="mono" style={{ color: '#10b981', fontWeight: 700 }}>
                    {cue.trigType}
                  </td>
                  <td className="mono">
                    Fade: {cue.cueFadeOut !== undefined ? `${cue.cueFadeIn}/${cue.cueFadeOut}s` : `${cue.cueFadeIn}s`} | Delay: {cue.cueDelay}s
                  </td>
                  <td className="mono">Event #{ev.eventIndex}</td>
                  <td className="mono">
                    <span style={{ color: '#f59e0b', fontWeight: 700 }}>{ev.token}</span>{' '}
                    Seq {ev.targetSequenceId} Cue {ev.cueDestinationNumber} ("{ev.cueDestinationName}")
                  </td>
                  <td className="mono" style={{ color: 'var(--accent-cyan)' }}>
                    {ev.timing.formattedRelative} (F#{ev.timing.relativeFrames})
                  </td>
                  <td className="mono" style={{ color: 'var(--accent-ma3)', fontWeight: 700 }}>
                    {ev.timing.formattedAbsoluteSmpte} ({ev.timing.formattedMa3Time})
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
