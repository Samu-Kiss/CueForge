import { expect, it, vi } from 'vitest';
import { loopWindow, momentLoop } from '../momentLoop';

it('bounds previews at both ends and centers them on the moment', () => {
  expect(loopWindow(7,10,120,4)).toEqual({start:5,end:9});
  expect(loopWindow(0,10,120,4)).toEqual({start:0,end:2});
  expect(loopWindow(9,10,120,4)).toEqual({start:7,end:10});
});

it('loops only audible material with track gain and disconnects on stop', () => {
  const left = new Float32Array(3000), right = new Float32Array(3000);
  const src = {start:vi.fn(),stop:vi.fn(),connect:vi.fn(),disconnect:vi.fn(),loop:false};
  const ctx = {sampleRate:1000,createBuffer:()=>({getChannelData:(ch:number)=>ch?right:left}),createBufferSource:()=>src} as unknown as AudioContext;
  const data = new Float32Array(6000).fill(0.5);
  const buffer = {sampleRate:2000,duration:3,numberOfChannels:1,getChannelData:()=>data} as unknown as AudioBuffer;
  const stop = momentLoop(ctx,[{id:'vocals',gain:0.5,buffer},{id:'bass',gain:0,buffer}],1,120,4);
  expect(src.loop).toBe(true);
  expect(src.start).toHaveBeenCalledOnce();
  expect(left[1000]).toBe(0.25);
  expect(right[1000]).toBe(0.25);
  expect(left[0]).toBe(0);
  expect(data[0]).toBe(0.5);
  stop();
  expect(src.stop).toHaveBeenCalledOnce();
  expect(src.disconnect).toHaveBeenCalledOnce();
});

it('follows the output clock across repeats and cancels animation on stop', () => {
  const frame = vi.fn().mockReturnValue(42), cancel = vi.fn();
  vi.stubGlobal('requestAnimationFrame',frame);
  vi.stubGlobal('cancelAnimationFrame',cancel);
  try {
    const ctx = {currentTime:10,outputLatency:0.1,sampleRate:1000,
      createBuffer:()=>({getChannelData:()=>new Float32Array(4000)}),
      createBufferSource:()=>({start:vi.fn(),stop:vi.fn(),connect:vi.fn(),disconnect:vi.fn()})};
    const buffer = {sampleRate:1000,duration:20,numberOfChannels:1,getChannelData:()=>new Float32Array(20000)} as unknown as AudioBuffer;
    const follow = vi.fn();
    const stop = momentLoop(ctx as unknown as AudioContext,[{id:'master',gain:1,buffer}],7,120,4,follow);
    expect(follow).toHaveBeenLastCalledWith(5);
    ctx.currentTime=12.1;
    frame.mock.calls[0][0]();
    expect(follow).toHaveBeenLastCalledWith(7);
    ctx.currentTime=14.35;
    frame.mock.calls[1][0]();
    expect(follow).toHaveBeenLastCalledWith(5.25);
    stop();
    expect(cancel).toHaveBeenCalledWith(42);
  } finally { vi.unstubAllGlobals(); }
});
