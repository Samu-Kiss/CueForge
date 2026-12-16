import { CompiledShow, ExportConfiguration } from '../../types/cueforge';
import { SongSection, sectionAt, sectionColor } from '../../core/sectionColors';

export interface SequencePreviewTabProps {
  compiledShow: CompiledShow;
  config: ExportConfiguration;
  /** Song sections, to show which part of the song each cue belongs to. */
  sections?: SongSection[];
}

const seconds = (value: number) => `${Math.round(value * 100) / 100} s`;

/** The sequence as grandMA3 will build it: one row per cue, with its section, timing and timecode event. */
export function SequencePreviewTab({ compiledShow, config, sections = [] }: SequencePreviewTabProps) {
  return (
    <div className="sequence-view">
      <p className="sequence-target">
        Sequence <strong className="mono">{config.sequenceId}</strong> “{config.sequenceName}” · Timecode{' '}
        <strong className="mono">{config.timecodeId}</strong> “{config.timecodeName}” · {compiledShow.cues.length} cues at {config.frameRate} fps
      </p>
      <div tabIndex={0} role="region" aria-labelledby="preview-table-caption" className="table-wrapper">
        <table className="cue-table sequence-table">
          <caption id="preview-table-caption" className="visually-hidden">grandMA3 sequence cues and their timecode events</caption>
          <thead>
            <tr>
              {sections.length > 0 && <th>Section</th>}
              <th>Cue</th>
              <th>Name</th>
              <th>Category</th>
              <th>Trig</th>
              <th>Fade</th>
              <th>Delay</th>
              <th>Event</th>
              <th>Timecode</th>
            </tr>
          </thead>
          <tbody>
            {compiledShow.cues.map((cue, idx) => {
              const ev = compiledShow.events[idx];
              const section = ev ? sectionAt(sections, ev.timing.rawAudioSeconds) : undefined;
              const previous = idx > 0 && compiledShow.events[idx - 1] ? sectionAt(sections, compiledShow.events[idx - 1].timing.rawAudioSeconds) : undefined;
              const firstInSection = section && section !== previous;
              return (
                <tr key={cue.sourceMarkerId} className={firstInSection ? 'is-section-start' : undefined}>
                  {sections.length > 0 && <td>
                    {section ? (
                      <span className={`sequence-section ${firstInSection ? '' : 'is-repeat'}`} style={{ ['--band' as string]: sectionColor(section.label) }}>
                        {section.label}
                      </span>
                    ) : <span className="sequence-none">—</span>}
                  </td>}
                  <th scope="row" className="mono">{cue.cueNumber}</th>
                  <td className="sequence-name">{cue.name}</td>
                  <td>{cue.category}</td>
                  <td className="mono">{cue.trigType}</td>
                  <td className="mono">{cue.cueFadeOut !== undefined ? `${cue.cueFadeIn} / ${cue.cueFadeOut} s` : seconds(cue.cueFadeIn)}</td>
                  <td className="mono">{seconds(cue.cueDelay)}</td>
                  <td className="mono">{ev ? `${ev.token} → Cue ${ev.cueDestinationNumber}` : '—'}</td>
                  <td className="mono">{ev ? ev.timing.formattedAbsoluteSmpte : '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
