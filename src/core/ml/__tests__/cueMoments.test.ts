import { expect, it } from 'vitest';
import { cueMoments, soloMoments } from '../cueMoments';

const bars = Array.from({ length: 6 }, (_, i) => ({
  start: i*2, end: i*2+2, beats:4, low:0, mid:0, high:0, loudness:0.5, flux:0,
  stems:{ vocals:0 },
}));
const base = { bars, beatsPerBar:4, events:[] };
it('reports a sustained swap without listing individual hits or a one-bar variation', () => {
  const swap = (until:number) => {
    const kick:number[] = [], snare:number[] = [];
    for (const {start} of bars) {
      const shift = start >= 4 && start < until ? 0.5 : 0;
      kick.push(start+shift,start+1+shift);
      snare.push(start+0.5-shift,start+1.5-shift);
    }
    return cueMoments({...base,drumHits:{kick,snare}},[]);
  };
  expect(swap(12).map(m => [m.time,m.label])).toEqual([[4,'Kick + Snare pattern']]);
  expect(swap(6)).toEqual([]);
  expect(swap(0)).toEqual([]);
});
it('distinguishes a crescendo from an abrupt jump', () => {
  const run = (values:number[]) => cueMoments({...base,bars:values.map((loudness,i)=>({...bars[i],loudness}))},[]);
  expect(run([0.1,0.3,0.5,0.8,0.9]).map(m=>m.kind)).toEqual(['crescendo']);
  expect(run([0.1,0.1,0.9,0.9])).toEqual([]);
});
it('keeps vocal pickups and requires vocal space for a possible solo', () => {
  const tracks = [{ name:'Guitar',levels:[0,0,1,1,0,0] }];
  expect(soloMoments(bars,tracks)[0].label).toBe('Guitar solo?');
  expect(soloMoments(bars.map(b=>({...b,stems:{vocals:1}})),tracks)).toEqual([]);
  expect(cueMoments({...base,vocalEntries:[4.12]},[])[0].time).toBe(4.12);
});
