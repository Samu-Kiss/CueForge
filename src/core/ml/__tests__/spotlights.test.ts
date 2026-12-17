import { it, expect } from 'vitest';
import { partLevel, spotlights } from '../spotlights';

it.each(['vocals','drums','bass','melody'] as const)('recognizes %s in isolation',source=>{
  const track = partLevel(source,source,[new Float32Array(400).fill(0.2)],100);
  const rest = partLevel('rest','band',[new Float32Array(400)],100);
  expect(spotlights([track,rest])[0].label).toBe(source+' only');
  expect(spotlights([track])).toEqual([]);
  expect(spotlights([track,track])).toEqual([]);
});
it('bridges breaths with soft backing and ends on the band return',()=>{
  const vocals = {name:'Vocals',source:'vocals' as const,rms:Array.from({length:24},(_,i)=>i===9||i===10 ? 0 : 0.12)};
  const piano = {name:'Piano',source:'melody' as const,rms:Array.from({length:24},(_,i)=>i<20 ? 0.012 : 0.13)};
  const result = spotlights([vocals,piano]);
  expect(result).toHaveLength(1);
  expect(result[0].label).toBe('Vocals spotlight');
  expect(result[0].reason).toContain('5.00 s');
});

it('finds a melodic handoff over rhythm backing but ignores a short vocal rest',()=>{
  const run = (gap:number, name:string) => {
    const track = (before:number,during:number) => Array.from({length:gap+24},(_,i)=>i>=16 && i<16+gap ? during : before);
    return spotlights([
      {name:'Vocals',source:'vocals',rms:track(0.15,0)},
      {name,source:'melody',rms:track(0.06,0.08)},
      {name:'Drums',source:'drums',rms:track(0.07,0.08)},
      {name:'Bass',source:'bass',rms:track(0.08,0.08)},
    ]);
  };
  expect(run(32,'Guitar')).toMatchObject([{time:4,end:12,label:'Guitar lead'}]);
  expect(run(32,'Piano')[0].label).toBe('Piano lead');
  expect(run(16,'Piano')).toEqual([]);
});
