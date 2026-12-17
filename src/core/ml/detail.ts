import type { SongAnalysis } from './musicAnalysis';
import type { SongMoment } from './moments/detectMoments';

// A sustained vocal gap with accompaniment can split a verse or chorus.
// Snap to existing boundaries; keep named solos, bridges and chart key changes.
export function instrumentalSections(a: SongAnalysis): SongAnalysis {
  const { bars } = a;
  let sections = a.sections;
  const quiet = (i:number) => (bars[i].stems?.vocals ?? 1) < 0.12;
  for (let i=0; i<bars.length; i++) {
    if (!quiet(i)) continue;
    const start = i;
    while (i+1 < bars.length && quiet(i+1)) i++;
    if (!start || i-start < 2 || !bars.slice(0,start).some(b => (b.stems?.vocals ?? 0) > 0.3)) continue;
    const active = bars.slice(start,i+1).filter(b => Math.max(b.stems?.other ?? 0,b.stems?.bass ?? 0,b.stems?.drums ?? 0) >= 0.25);
    if (active.length < 3) continue;
    const label = i === bars.length-1 ? 'Outro' : 'Instrumental';
    const lo = bars[start].start, hi = bars[i].end;
    const margin = (bars[start].end-lo)*0.8;
    sections = sections.flatMap(s => {
      if (!/^(verse|chorus|pre-chorus|hook)( [0-9]+)?$/i.test(s.label) || s.end <= lo || s.start >= hi) return [s];
      const from = lo-s.start < margin ? s.start : lo;
      const to = s.end-hi < margin ? s.end : hi;
      if (to-from < 2*margin) return [s];
      const remainder = {...s, keyChange:undefined};
      return [
        ...(from>s.start ? [{...s,end:from}] : []),
        {...(from>s.start ? remainder : s), start:from,end:to,label,vocals:false},
        ...(to<s.end ? [{...remainder,start:to}] : []),
      ];
    });
  }
  const merged: typeof sections = [];
  for (const s of sections) {
    const prev = merged.at(-1);
    if (prev && s.label === 'Outro' && prev.label === 'Outro' && s.keyChange === undefined)
      merged[merged.length-1] = {...prev,end:s.end};
    else merged.push(s);
  }
  return {...a,sections:merged};
}

export function detailedMoments(a: SongAnalysis, base: SongMoment[], detail: number): SongMoment[] {
  const leads = base.filter(m => m.kind === 'solo' && m.end !== undefined);
  // Breaths inside an exposed vocal line aren't stops of the whole band.
  const out = base.filter(m => !(['stop','return'].includes(m.kind) && leads.some(l => m.time > l.time && m.time < l.end!)))
    .filter(m => detail >= (m.kind === 'drop' || m.kind === 'return' || m.kind === 'stop' ? 0 :
    m.kind === 'entry' && m.source === 'vocals' ? 0.1 :
    m.kind === 'roll' || m.kind === 'crescendo' || m.kind === 'solo' ? 0.25 :
    m.kind === 'pattern' || m.kind === 'fill' ? 0.45 : m.level === 1 ? 0.3 : 0.5));
  const add = (m:SongMoment) => {
    if (!out.some(x => Math.abs(x.time-m.time)<0.18) &&
        !a.sections.some(s=>Math.abs(s.start-m.time)<0.2) &&
        !a.events.some(e=>Math.abs(e.start-m.time)<0.2)) out.push(m);
  };
  if (detail >= 0.55) for (const time of a.vocalEntries ?? []) {
    if (!base.some(m => /Vocals/.test(m.label) && Math.abs(m.time-time)<0.8))
      add({time,kind:'entry',source:'vocals',label:'Vocal phrase',level:2,strength:0.6,reason:'The voice resumes after a pause.'});
  }
  if (detail >= 0.5) {
    const first = out.find(m => m.kind==='entry' && m.source==='melody' && m.time<10);
    if (first && first.label === 'Melody in') out[out.indexOf(first)] = {...first,label:'Opening accent',kind:'accent',reason:'First melodic attack after the quiet opening.'};
  }
  const h = a.drumHits;
  if (!h || detail < 0.5) return out;
  const kick = h.kick ?? [], snare = h.snare ?? [], cymbal = h.cymbal ?? [], tom = h.tom ?? [];
  const near = (times:number[],t:number) => times.some(x=>Math.abs(x-t)<0.045);
  const beat = 60/(a.bpm || 120);
  const accent = (time:number,label:string,reason:string,threshold:number) => {
    if (detail >= threshold) add({time,label,reason,level:2,source:'drums',kind:'accent',strength:threshold});
  };
  const mark = (time:number, label:string, kind:SongMoment['kind'], reason:string) => {
    const prior = out.find(m => Math.abs(m.time-time)<0.28 && m.source === 'drums');
    if (kind === 'drop' || label === 'Drums back') {
      for (let j=out.length-1;j>=0;j--) {
        const m = out[j];
        if (m.source === 'drums' && ['entry','pattern','half-time'].includes(m.kind) && Math.abs(m.time-time)<0.55) out.splice(j,1);
      }
      out.push({time, label, kind, reason, level:1, source:'drums',strength:0.95});
      return;
    }
    if (prior) {
      if (!prior.label.includes(label)) out[out.indexOf(prior)] = {...prior,label:prior.label+' + '+label,reason:prior.reason+' '+reason};
    } else if (!out.some(m=>Math.abs(m.time-time)<0.18 && m.kind===kind)) {
      out.push({time,label,kind,reason,level:1,source:'drums',strength:0.88});
    }
  };
  // Only the beginning of a sustained pulse, including a pickup before the first downbeat.
  for (const [i,t] of kick.entries()) {
    const regular = (j:number, period:number) => Math.abs(kick[j+1]-kick[j]-period)<period*0.15;
    for (const period of [beat,beat/2]) {
      if (regular(i-1,period) || ![0,1,2,3,4,5].every(j=>regular(i+j,period))) continue;
      if (period === beat && out.some(m=>m.kind==='entry' && m.source==='drums' && Math.abs(m.time-t)<beat)) continue;
      if (period === beat && i > 1 && t-kick[i-1]<beat*4) continue;
      if (period < beat && out.some(m=>m.kind==='double-time' && Math.abs(m.time-t)<beat*2)) continue;
      mark(t,period === beat ? 'Kick pulse' : 'Double-time kick', 'pattern','A steady kick pattern lasts at least six intervals.');
    }
  }
  for (const [i,t] of snare.entries()) {
    if (Math.abs(snare[i+1]-t-beat)<beat*0.15 && (i===0 || t-snare[i-1]>beat*8))
      mark(t,'Snare accents','accent','A pair of snare accents enters after a long gap.');
  }
  for (const [i,t] of cymbal.entries()) {
    if (!near(kick,t)) continue;
    const before = kick.filter(x=>x<t-0.06).at(-1);
    const rest = before === undefined ? 0 : t-before;
    const continues = kick.filter(x=>x>t+0.06 && x<t+beat*4.2).length>=3;
    const rush = snare.filter(x=>x<t && x>=t-beat*1.6).length>=5;
    if (continues && (rush || (rest>beat*3 && rest<beat*8))) {
      const cut = out.find(m=>m.kind==='half-time' && m.time<t && m.time>=t-beat*5);
      if (cut && rest>beat*3) out.splice(out.indexOf(cut),1);
      if (!a.events.some(e=>e.kind==='drop' && Math.abs(e.start-t)<0.6)) {
        const back = out.find(m=>m.kind==='return' && Math.abs(m.time-t)<0.6);
        if (back) out.splice(out.indexOf(back),1);
        mark(t,'Drop','drop','Kick and cymbal restart the groove after a break or snare roll.');
      }
    } else if (i && t-cymbal[i-1]>beat*8 && rest>beat*8) {
      mark(t,continues ? 'Drums back' : 'Crash accent','accent','Kick and cymbal return together after a long break.');
    }
  }
  const last = kick.at(-1);
  if (last && a.durationSeconds-last>beat*4 && kick.filter(t=>last-t<beat*4).length>=6) {
    const tail = kick.filter(t=>last-t<=beat*4);
    const start = tail.find((t,i)=>tail[i+1]-t<beat*0.65);
    if (start && !out.some(m=>['fill','roll'].includes(m.kind) && Math.abs(m.time-start)<beat*2))
      mark(start,'Ending fill','fill','A quick kick figure leads into the final drum cutoff.');
  }
  // Mark the first run once, at the played attack rather than the nearest grid line.
  for (let i=0; i+3<kick.length; i++) {
    const time = kick[i];
    const intervals = [0,1,2].map(j=>kick[i+j+1]-kick[i+j]);
    const period = [beat,beat*2,beat/2].find(p => intervals.every(dt=>Math.abs(dt-p)<p*0.15));
    if (!period) continue;
    const note = period === beat ? 'quarter notes' : period > beat ? 'half notes' : 'eighth notes';
    const reason = 'Steady kick pattern in '+note+' starts here.';
    const prior = out.find(m=>m.source==='drums' && Math.abs(m.time-time)<Math.min(0.26,period*0.5));
    if (prior) {
      const label = prior.kind==='drop' ? prior.label : 'Kick pattern'+(prior.label.includes('Crash')?' + Crash':'');
      out[out.indexOf(prior)] = {...prior, time, openingKick:true, level:1, label, reason:prior.reason+' '+reason};
    } else {
      out.push({time,openingKick:true,kind:'pattern',label:'Kick pattern',source:'drums',level:1,strength:0.9,reason});
    }
    break;
  }

  // A short cymbal punctuation after a rise or a roll. Reject sustained
  // ride patterns and don't interpret every cymbal in a groove as a crash.
  for (let i=0;i<cymbal.length-1;i++) {
    const t=cymbal[i];
    const followsBuild = a.events.some(e=>e.kind==='build' && Math.abs(e.end-t)<=beat) ||
      base.some(m=>['roll','crescendo'].includes(m.kind) && m.time<t && t-m.time<=beat*a.beatsPerBar) ||
      snare.filter(x=>x<t && x>=t-beat*2).length>=5;
    if (!followsBuild || (!near(kick,t) && !near(snare,t))) continue;
    let end=i;
    while (end+1<cymbal.length && cymbal[end+1]-cymbal[end]<=beat*2.15) end++;
    const count=end-i+1;
    if (count>=2 && count<=4 && cymbal.slice(i+1,end+1).every((x,j)=>x-cymbal[i+j]>=beat*0.36)) {
      for (let j=i;j<=end;j++) {
        const time=cymbal[j];
        const label='Crash '+(j-i+1)+'/'+count;
        const reason='Short cymbal sequence after a build or roll.';
        const prior=out.find(m=>Math.abs(m.time-time)<0.12);
        if (prior) out[out.indexOf(prior)]={...prior,label:prior.label+' + '+label,level:1,reason:prior.reason+' '+reason};
        else out.push({time,label,reason,kind:'accent',source:'drums',level:1,strength:0.85});
      }
    }
    i=end;
  }
  // Priority order makes each higher setting additive, even for coincident hits.
  for (const [i,t] of cymbal.entries()) {
    if (t-(cymbal[i-1] ?? -Infinity)>beat*2 && near(kick,t))
      accent(t,'Kick + cymbal','A kick opens a new cymbal phrase.',0.6);
  }
  for (const [i,t] of tom.entries()) {
    if (t-(tom[i-1] ?? -Infinity)>beat*2 && tom[i+1]-t<beat*1.5)
      accent(t,'Tom run','First tom of a cluster after a break.',0.7);
  }
  for (const [i,t] of snare.entries()) {
    if (t-(snare[i-1] ?? -Infinity)>beat*3 && snare[i+1]-t<beat*2.1)
      accent(t,'Snare in','The snare resumes after three or more beats.',0.75);
  }
  for (const [i,t] of cymbal.entries()) {
    if (t-(cymbal[i-1] ?? -Infinity)>beat && near(snare,t))
      accent(t,'Snare + cymbal','A snare and cymbal land together after a cymbal gap.',0.8);
  }
  for (const [i,t] of kick.entries()) {
    if (t-kick[i-1]>beat*1.4 && kick[i+1]-t<beat*0.65)
      accent(t,'Kick pickup','A close pair of kicks breaks a gap.',0.85);
  }
  for (const [i,t] of snare.entries()) {
    if (t-snare[i-1]>beat*0.8 && snare[i+1]-t<beat*0.55)
      accent(t,'Snare pickup','A fast snare figure starts after a slower interval.',0.9);
  }
  for (const threshold of [0.95, 1]) {
    for (const [i,t] of kick.entries()) {
      if (!near(snare,t) || near(snare,kick[i-1])) continue;
      const opens = !kick.slice(Math.max(0,i-5),i).some(x => t-x < beat*3 && near(snare,x));
      if (opens === (threshold === 0.95))
        accent(t,'Kick + snare','A synchronized accent interrupts the alternating groove.',threshold);
    }
  }
  return out;
}
