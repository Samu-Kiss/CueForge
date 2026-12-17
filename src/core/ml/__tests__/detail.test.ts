import { expect, it } from 'vitest';
import { detailedMoments, instrumentalSections } from '../detail';
import type { SongAnalysis } from '../musicAnalysis';

const song: SongAnalysis = {
  bpm:120, beatsPerBar:4, beats:[], grid:[], downbeats:[], events:[], durationSeconds:20,
  sections:[{start:0,end:20,label:'Chorus',energy:0.8,character:'mixed',vocals:true}],
  bars:Array.from({length:10},(_,i)=>({start:i*2,end:i*2+2,beats:4,low:1,mid:1,high:1,flux:1,loudness:1,
    stems:{vocals:i<2 || i===5 || i===6 ? 1 : 0, drums:1}})),
  drumHits:{ kick:[1,3,5,7,9], cymbal:[1,5], snare:[3,7,9], tom:[11,11.3] },
};
it('splits sustained gaps and keeps a contiguous structure with one outro',()=>{
  const result = instrumentalSections(song);
  expect(result.sections.map(s=>[s.start,s.end,s.label])).toEqual([
    [0,4,'Chorus'],[4,10,'Instrumental'],[10,14,'Chorus'],[14,20,'Outro'],
  ]);
  expect(result.sections[1].vocals).toBe(false);
  expect(instrumentalSections(result).sections).toEqual(result.sections);
});
it('does not call silence or a short vocal rest an instrumental',()=>{
  const bars = song.bars.map((b,i)=>({...b,stems:{vocals:i===2 || i===3 || i>=7 ? 0 : 1, drums:i>=7 ? 0 : 1}}));
  expect(instrumentalSections({...song,bars}).sections).toEqual(song.sections);
});
it('adds accents without losing earlier suggestions or listing all hits',()=>{
  let previous:number[] = [];
  for(let i=0;i<=20;i++){
    const times = detailedMoments(song,[],i/20).map(m=>m.time);
    expect(times).toEqual(expect.arrayContaining(previous));
    expect(new Set(times).size).toBe(times.length);
    if(i===10) expect(times).toEqual([]);
    previous=times;
  }
  expect(previous).toEqual(expect.arrayContaining([1,5,11]));
  expect(previous).not.toContain(11.3);
});

it('hears a drop on the return after a break, not half time during it', () => {
  const a = {...song, drumHits:{kick:[1,1.5,2,4,4.5,5,5.5], cymbal:[4]}};
  const result = detailedMoments(a,[{kind:'half-time', label:'Half time',time:2.1,level:2,source:'drums',reason:'',strength:1}],0.5);
  expect(result.map(m=>[m.time,m.kind])).toEqual([[4,'drop']]);
});
it('names a drop after a snare roll and a fill leading to the ending', () => {
  const a = {...song, drumHits:{kick:[1,2,2.5,3,3.5,8,8.25,8.5,8.75,9,9.25], cymbal:[2],snare:[1.3,1.45,1.6,1.75,1.9]}};
  const result = detailedMoments(a,[],0.5);
  expect(result.map(m=>m.label)).toEqual(expect.arrayContaining(['Drop','Ending fill']));
});

it('marks the kick pattern once at its first real attack after a pickup',()=>{
  const kick = [8.93,9.18,9.65,10.1,10.58,11.02,11.49,11.95,12.42,12.89];
  const a = {...song,bpm:130,drumHits:{kick}};
  expect(detailedMoments(a,[],0.5).map(m=>m.time)).toEqual([9.18]);
});
it('keeps the crash sequence after a build and ignores a continuing ride',()=>{
  const a:SongAnalysis = {...song,events:[{kind:'build',start:0,end:4,confidence:1,reason:'rise'}],
    drumHits:{kick:[4],cymbal:[4,4.5,5]}};
  expect(detailedMoments(a,[],0.5).map(m=>m.label)).toEqual(['Crash 1/3','Crash 2/3','Crash 3/3']);
  a.drumHits!.cymbal!.push(5.5,6,6.5);
  expect(detailedMoments(a,[],0.5)).toEqual([]);
});
