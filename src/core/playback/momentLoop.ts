import { heardContextTime } from './audioClock';
import type { EngineTrack } from './PlaybackEngine';
import type { AudioStem } from '../stemManager';
import type { TransientCandidate } from '../multiBandAnalysis';

export function sourceFor(c: TransientCandidate, stems: AudioStem[]) {
  // Older suggestions lack source metadata. Use explicit instrument names only.
  const label = c.suggestedLabel;
  const legacy = /^(drum|snare|kick|crash|tom |hi-hat|half time|double time|full time)/i.test(label) ? 'Drums'
    : label.match(/^(Vocals|Guitar|Piano|Bass|Keys|Synth|Sax)\b/i)?.[1] ?? 'Mix';
  const name = typeof c.sourceStemName === 'string' && c.sourceStemName ? c.sourceStemName : legacy;
  const matches = stems.filter(s => {
    if (c.sourceStemId) return s.id === c.sourceStemId;
    const file = s.fileName?.replace(/\.[^.]+$/, '').split(/\s+-\s+/).at(-1);
    if (name === 'Other') return s.stemType === 'other' || s.stemType === 'custom';
    return [s.name, s.stemType, file].some(n=>n?.toLowerCase() === name.toLowerCase());
  });
  const track = matches.length === 1 ? matches[0] : undefined;
  const sources = name.split(' + ').map(part => {
    const type = part.toLowerCase();
    const role = ['guitar','guitarra','piano','keys','synth','sax','melody','violin','trumpet'].includes(type) ? 'other' : type;
    const title = track?.name && !/^Other(?: \d+)?$/i.test(track.name) ? track.name : part;
    return { title, type:track?.stemType ?? role };
  });
  return { name, sources, buffer: track?.audioBuffer };
}

export function loopWindow(time: number, duration: number, bpm: number, beats: number) {
  const bar = Math.max(1, Math.min(4, 60 * beats / (bpm || 120)));
  return { start: Math.max(0,time-bar), end: Math.min(duration,time+bar) };
}

// Copy only the preview, so the original audio and the transport stay untouched.
export function momentLoop(ctx: AudioContext, tracks: readonly EngineTrack[], time: number, bpm: number, beats: number, onFrame?: (seconds:number)=>void) {
  const active = tracks.filter(t=>t.gain>0 && time<t.buffer.duration);
  if (time<0 || !active.length) throw new Error('No audible tracks at this moment');
  const duration = Math.max(...active.map(t=>t.buffer.duration));
  const {start,end} = loopWindow(time,duration,bpm,beats);
  const rate = ctx.sampleRate;
  const count = Math.round((end-start)*rate);
  const clip = ctx.createBuffer(2,count,rate);
  const fade = Math.min(Math.floor(count/2),Math.round(rate*0.006));
  for (let ch=0;ch<2;ch++) {
    const data = clip.getChannelData(ch);
    for (const {buffer,gain} of active) {
      const input = buffer.getChannelData(Math.min(ch,buffer.numberOfChannels-1));
      const offset = start*buffer.sampleRate;
      const step = buffer.sampleRate/rate;
      for (let i=0;i<count;i++) {
        const pos = offset+i*step;
        const j = Math.floor(pos);
        if (j>=input.length) break;
        data[i] += gain*(input[j]+((input[j+1] ?? input[j])-input[j])*(pos-j));
      }
    }
    for (let i=0;i<fade;i++) {
      data[i] *= i/fade;
      data[count-1-i] *= i/fade;
    }
  }
  const node = ctx.createBufferSource();
  node.buffer = clip;
  node.loop = true;
  node.connect(ctx.destination);
  const when = ctx.currentTime;
  node.start(when);
  let frame = 0;
  if (onFrame) {
    const tick = () => {
      const elapsed = Math.max(0, heardContextTime(ctx,performance.now()) - when);
      onFrame(start + elapsed % (count/rate));
      frame = requestAnimationFrame(tick);
    };
    tick();
  }
  return () => {
    if (onFrame) cancelAnimationFrame(frame);
    node.stop();
    node.disconnect();
  };
}
