import type { SongAnalysis } from './musicAnalysis';
import type { SongMoment } from './moments/detectMoments';
import type { BarFeatures } from './songFeatures';

type Input = Pick<SongAnalysis, 'bars' | 'drumHits' | 'events' | 'vocalEntries' | 'beatsPerBar'>;

// Compare stable phrases on both sides. A single unusual bar is handled by the fill detector.
export function cueMoments(a: Input, existing: SongMoment[]): SongMoment[] {
  const { bars, drumHits, beatsPerBar } = a;
  const out = existing.filter(m => m.kind !== 'crash');
  const near = (t: number, kinds: string[], radius: number) =>
    out.some(m => kinds.includes(m.kind) && Math.abs(m.time - t) < radius);
  if (drumHits) {
    const slots = beatsPerBar * 4;
    const pieces = ['kick', 'snare', 'tom', 'hihat', 'cymbal'] as const;
    const patterns = bars.map(() => pieces.map(() => new Set<number>()));
    pieces.forEach((piece, k) => {
      let i = 0;
      for (const t of drumHits[piece] ?? []) {
        while (i + 1 < bars.length && t >= bars[i + 1].start) i++;
        const b = bars[i];
        if (!b || b.beats !== beatsPerBar || t >= b.end) continue;
        const slot = Math.round(slots * (t - b.start) / (b.end - b.start));
        if (slot >= 0) patterns[i + Number(slot === slots)]?.[k].add(slot % slots);
      }
    });
    const diff = (x: Set<number>, y: Set<number>) => {
      const shared = [...x].filter(v => y.has(v)).length;
      return 1 - shared / (x.size + y.size - shared || 1);
    };
    for (let i = 2; i + 1 < bars.length; i++) {
      const time = bars[i].start;
      const changed = pieces.filter((_, k) => {
        const [p, q, r, s] = patterns.slice(i - 2, i + 2).map(row => row[k]);
        const stable = (x: Set<number>, y: Set<number>) => (!x.size && !y.size) || diff(x,y) <= 0.34;
        return Math.max(q.size,r.size) >= 2 && stable(p,q) && stable(r,s) && diff(q,r) >= 0.6;
      });
      if (!changed.length || near(time, ['double-time','half-time','roll','fill','return','drop'], 0.7)) continue;
      const label = changed.map(p => p === 'hihat' ? 'Hi-hat' : p[0].toUpperCase() + p.slice(1)).join(' + ') + ' pattern';
      const prior = out.find(m => m.source === 'drums' && Math.abs(m.time - time) < 0.6 && ['pattern','entry'].includes(m.kind));
      if (prior?.kind === 'entry') continue;
      const moment: SongMoment = { time, label, source: 'drums', kind: 'pattern', level: 1, strength: 0.8,
        reason: 'The rhythm changes after two stable bars and repeats for at least two bars.' };
      if (prior) out[out.indexOf(prior)] = moment;
      else out.push(moment);
    }
  }
  for (const t of a.vocalEntries ?? []) {
    const i = bars.findIndex(b => t >= b.start && t < b.end);
    if (i < 1 || out.some(m => /Vocals/.test(m.label) && Math.abs(m.time - t) < 0.8)) continue;
    const last = bars.slice(Math.max(0,i-2), i);
    if (last.some(b => (b.stems?.vocals ?? 1) > 0.12)) continue;
    out.push({ time:t, label:'Vocals in', source:'vocals', kind:'entry', level:1, strength:0.8,
      reason:'The vocal stem comes in after a quiet passage.' });
  }
  for (let i = 0; i + 3 < bars.length; i++) {
    const run = bars.slice(i,i+4);
    const time = run[0].start;
    const rise = run[3].loudness - run[0].loudness;
    if (rise < 0.32 || run[3].loudness < 0.6 || run.some((b,j) => j && b.loudness < run[j-1].loudness + 0.035)) continue;
    if (a.events.some(e => e.kind === 'build' && e.start < run[3].end && e.end > time)) continue;
    out.push({ time, kind:'crescendo', source:'band', label:'Crescendo', level:1, strength:rise,
      reason:'The mix grows louder over four consecutive bars.' });
    while (i+4 < bars.length && bars[i+4].loudness > bars[i+3].loudness) i++;
    i += 3;
  }
  return out.sort((x,y) => x.time-y.time);
}

export function soloMoments(bars: BarFeatures[], tracks: { name:string; levels:number[] }[]): SongMoment[] {
  const out: SongMoment[] = [];
  for (const { name, levels } of tracks) {
    for (let i=2; i+1<bars.length; i++) {
      const lead = (j:number) => levels[j] >= 0.72 && (bars[j].stems?.vocals ?? 1) < 0.12;
      if (!lead(i) || !lead(i+1) || Math.max(levels[i-1],levels[i-2]) > 0.4) continue;
      if (tracks.some(t => t.levels !== levels && Math.max(t.levels[i],t.levels[i+1]) > 0.6)) continue;
      out.push({time:bars[i].start, kind:'solo', sourceName:name, source:'melody', label:name+' solo?', level:2, strength:0.65,
        reason:'Possible solo. This instrument comes forward for two bars while vocals are quiet.'});
    }
  }
  return out;
}
