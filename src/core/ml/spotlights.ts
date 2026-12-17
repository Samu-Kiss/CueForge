import type { SongMoment, MomentSource } from './moments/detectMoments';

export interface PartLevel {
  name: string;
  source: MomentSource;
  rms: number[];
}

// Absolute RMS preserves the balance between tracks. Normalizing each track
// independently would make a fading piano as loud as the lead vocal.
export function partLevel(name: string, source: MomentSource, channels: Float32Array[], rate: number): PartLevel {
  const hop = Math.round(rate / 4);
  const rms: number[] = [];
  for (let i=0; i+hop<=channels[0].length; i+=hop) {
    let power = 0;
    for (const channel of channels)
      for (let j=i; j<i+hop; j+=8) power += channel[j] ** 2;
    rms.push(Math.sqrt(power / (channels.length * Math.ceil(hop/8))));
  }
  return { name, source, rms };
}

export function spotlights(parts: PartLevel[], secondsPerBar = 2): SongMoment[] {
  if (parts.length < 2) return [];
  const moments: SongMoment[] = [];
  const frames = Math.min(...parts.map(p => p.rms.length));
  const total = Array.from({length:frames}, (_,i) => parts.reduce((sum,p)=>sum+p.rms[i]**2,0));
  for (const part of parts) {
    const sorted = [...part.rms].sort((a,b)=>a-b);
    const floor = Math.max(0.003, sorted[Math.floor(sorted.length*0.9)]*0.24);
    const ratio = (i:number) => part.rms[i]**2 / Math.max(total[i],1e-10);
    const clear = (i:number) => part.rms[i]>=floor && ratio(i)>=0.84;
    for (let i=0; i<frames; i++) {
      if (!clear(i)) continue;
      let start=i, end=i, count=1, isolated=ratio(i)>0.995;
      // Allow breaths and short rests, but stop when another track takes over.
      for (let j=i+1;j<frames && j-end<=7;j++) {
        if (clear(j)) {
          end=j; count++;
          isolated = isolated && ratio(j)>0.995;
        } else if (total[j]-part.rms[j]**2 > floor**2*2) break;
      }
      i=end;
      if (count<7 || count<0.55*(end-start+1)) continue;
      while (start>0 && part.rms[start-1]>=floor && ratio(start-1)>=0.58) start--;
      const time=start/4;
      moments.push({sourceName:part.name,time,end:(end+1)/4,source:part.source,kind:'solo',level:1,strength:isolated?0.95:0.82,
        label:part.name+(isolated?' only':' spotlight'),
        reason:part.name+' dominates the separated tracks from '+time.toFixed(2)+' to '+((end+1)/4).toFixed(2)+' s.'});
    }
  }
  // A lead can stand out over a full rhythm section when the singer stops.
  // Require a sustained vocal gap and a rise relative to the preceding phrase.
  const vocals = parts.filter(p=>p.source==='vocals');
  const melodic = parts.filter(p=>p.source==='melody');
  if (!vocals.length || !melodic.length) return moments;
  const bar = Math.max(4,Math.round(secondsPerBar*4));
  const voice = total.map((_,i)=>Math.max(...vocals.map(v=>v.rms[i])));
  const threshold = Math.max(0.003,[...voice].sort((a,b)=>a-b)[Math.floor(frames*0.9)]*0.13);
  const power = (values:number[], start:number, end:number) =>
    values.slice(start,end).reduce((sum,v)=>sum+v*v,0)/Math.max(1,end-start);
  for (let i=1; i<frames; i++) {
    if (voice[i]>=threshold || voice[i-1]<threshold) continue;
    const start=i;
    while (i<frames && voice[i]<threshold) i++;
    if (i-start<3*bar || start<bar) continue;
    const before = Math.max(0,start-2*bar);
    if (power(voice,before,start)<4*threshold**2) continue;
    const ranked = melodic.map(p=>({part:p,energy:power(p.rms,start,i)})).sort((a,b)=>b.energy-a.energy);
    const {part,energy} = ranked[0];
    if (/^(other|instrument)$/i.test(part.name) || energy<0.000025 ||
        energy<2*(ranked[1]?.energy ?? 0) || energy<1.21*power(part.rms,before,start)) continue;
    if (part.rms.slice(start,i).filter(v=>v*v>0.2*energy).length<(i-start)*0.65) continue;
    if (moments.some(m=>m.source==='melody' && m.time<i/4 && (m.end ?? m.time)>start/4)) continue;
    moments.push({sourceName:part.name,time:start/4,end:i/4,kind:'solo',source:'melody',level:1,strength:0.8,
      label:part.name+' lead',reason:part.name+' rises above the melodic backing while vocals pause from '+
        (start/4).toFixed(2)+' to '+(i/4).toFixed(2)+' s.'});
  }
  return moments.sort((a,b)=>a.time-b.time);
}
