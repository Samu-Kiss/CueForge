import { useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import type { ChartSection, ParsedChart } from '../../core/chart/chartParser';
import { blankSection, CHART_SECTION_KINDS } from '../../core/chart/chartEdit';

interface ChartEditorProps {
  chart: ParsedChart;
  onApply: (chart: ParsedChart) => void;
  onCancel: () => void;
}

const toNumber = (value: string, min: number, max: number): number | undefined => {
  const n = Math.floor(Number(value));
  return value.trim() && Number.isFinite(n) && n >= min && n <= max ? n : undefined;
};

/** A number box that can be emptied while typing; empty means `undefined` (or `fallback` once it loses focus). */
function NumberField({ value, min, max, fallback, label, placeholder, onChange }: {
  value: number | undefined; min: number; max: number; fallback?: number; label: string; placeholder?: string;
  onChange: (value: number | undefined) => void;
}) {
  const [text, setText] = useState<string | null>(null);
  return (
    <input type="number" min={min} max={max} aria-label={label} placeholder={placeholder}
      value={text ?? (value === undefined ? '' : String(value))}
      onChange={(e) => { setText(e.target.value); const n = toNumber(e.target.value, min, max); onChange(n ?? fallback); }}
      onBlur={() => setText(null)} />
  );
}

/** Correct what CueForge read from the chart PDF: the song form, in the order it is played. */
export function ChartEditor({ chart, onApply, onCancel }: ChartEditorProps) {
  const [draft, setDraft] = useState<ParsedChart>(() => ({ ...chart, sections: chart.sections.map((s) => ({ ...s })) }));
  const setSection = (index: number, patch: Partial<ChartSection>) =>
    setDraft((d) => ({ ...d, sections: d.sections.map((s, i) => (i === index ? { ...s, ...patch } : s)) }));
  const move = (index: number, by: number) => setDraft((d) => {
    const sections = [...d.sections];
    const [item] = sections.splice(index, 1);
    sections.splice(index + by, 0, item);
    return { ...d, sections };
  });
  const remove = (index: number) => setDraft((d) => ({ ...d, sections: d.sections.filter((_, i) => i !== index) }));
  const add = () => setDraft((d) => ({ ...d, sections: [...d.sections, blankSection()] }));
  const valid = draft.sections.length > 0 && draft.sections.every((s) => s.label.trim());
  const apply = () => onApply({
    ...draft,
    sections: draft.sections.map((s) => ({ ...s, label: s.label.trim(), name: s.name.trim() || s.label.trim() })),
  });
  const kinds = (current: string) => (CHART_SECTION_KINDS as readonly string[]).includes(current) ? CHART_SECTION_KINDS : [current, ...CHART_SECTION_KINDS];

  return (
    <div className="chart-editor" role="group" aria-label="Correct the chart">
      <div className="chart-editor-meta">
        <label className="field-label">Song
          <input type="text" value={draft.title ?? ''} maxLength={120} onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value || undefined }))} />
        </label>
        <label className="field-label">Key
          <input type="text" value={draft.key ?? ''} maxLength={12} onChange={(e) => setDraft((d) => ({ ...d, key: e.target.value.trim() || undefined }))} />
        </label>
        <label className="field-label">BPM
          <NumberField min={20} max={300} value={draft.bpm} placeholder="From the audio" label="Chart BPM"
            onChange={(bpm) => setDraft((d) => ({ ...d, bpm }))} />
        </label>
        <label className="field-label">Beats per bar
          <NumberField min={1} max={16} value={draft.beatsPerBar} placeholder="From the audio" label="Chart beats per bar"
            onChange={(beatsPerBar) => setDraft((d) => ({ ...d, beatsPerBar }))} />
        </label>
      </div>
      <p className="chart-editor-hint">The sections in the order the song plays them. Bars are for one pass; leave them empty to let the audio decide. Key change is the new key where that section starts.</p>
      <table className="chart-editor-table">
        <thead>
          <tr><th scope="col">#</th><th scope="col">Name</th><th scope="col">Type</th><th scope="col">Times</th><th scope="col">Bars</th><th scope="col">Key change</th><th scope="col"><span className="visually-hidden">Order</span></th></tr>
        </thead>
        <tbody>
          {draft.sections.map((section, i) => (
            <tr key={i}>
              <td className="mono">{i + 1}</td>
              <td><input type="text" value={section.label} maxLength={80} aria-label={`Section ${i + 1} name`} title={section.name !== section.label ? `In the PDF: ${section.name}` : undefined}
                aria-invalid={!section.label.trim()} onChange={(e) => setSection(i, { label: e.target.value, name: e.target.value })} /></td>
              <td><select value={section.kind} aria-label={`Section ${i + 1} type`} onChange={(e) => setSection(i, { kind: e.target.value })}>
                {kinds(section.kind).map((k) => <option key={k} value={k}>{k}</option>)}
              </select></td>
              <td><NumberField min={1} max={16} fallback={1} value={section.repeats} label={`Section ${i + 1} times played`}
                onChange={(repeats) => setSection(i, { repeats: repeats ?? 1 })} /></td>
              <td><NumberField min={1} max={256} value={section.bars} placeholder="Auto" label={`Section ${i + 1} bars`}
                onChange={(bars) => setSection(i, { bars })} /></td>
              <td><input type="text" maxLength={8} value={section.keyChange === undefined ? '' : section.keyChange || '?'} placeholder="None" aria-label={`Section ${i + 1} key change`}
                title="The new key, like D or Bb. ? when the key changes but you don't know to what."
                onChange={(e) => { const v = e.target.value.trim(); setSection(i, { keyChange: v === '' ? undefined : v === '?' ? '' : v }); }} /></td>
              <td className="chart-editor-row-actions">
                <button type="button" className="icon-btn" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move section ${i + 1} up`} title="Move up"><ArrowUp size={13} /></button>
                <button type="button" className="icon-btn" disabled={i === draft.sections.length - 1} onClick={() => move(i, 1)} aria-label={`Move section ${i + 1} down`} title="Move down"><ArrowDown size={13} /></button>
                <button type="button" className="icon-btn" onClick={() => remove(i)} aria-label={`Delete section ${i + 1}`} title="Delete section"><Trash2 size={13} /></button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="chart-editor-actions">
        <button type="button" className="btn btn-sm" onClick={add}><Plus size={13} /> Add section</button>
        <span className="chart-editor-spacer" />
        <button type="button" className="btn btn-sm" onClick={onCancel}>Cancel</button>
        <button type="button" className="btn btn-sm btn-primary" disabled={!valid} onClick={apply}>Apply chart</button>
      </div>
    </div>
  );
}
