import { afterEach, describe, expect, it, vi } from 'vitest';
import { beatsInWindow, heardContextTime, songPositionAt, stemGains } from '../audioClock';
import { createPlayheadStore, quantizeSeconds } from '../playheadStore';
import { followPlayheadViewport } from '../../timelineNavigation';
import { PlaybackEngine } from '../PlaybackEngine';
import { MetronomeEngine } from '../../metronome';

describe('audio clock', () => {
  it('interpolates the output timestamp to the current frame', () => {
    const ctx = { currentTime: 10.2, getOutputTimestamp: () => ({ contextTime: 10, performanceTime: 5000 }) };
    expect(heardContextTime(ctx, 5100)).toBeCloseTo(10.1, 6);
  });

  it('never runs far ahead of the render clock when the audio thread stalls', () => {
    const ctx = { currentTime: 10, getOutputTimestamp: () => ({ contextTime: 10, performanceTime: 1 }) };
    expect(heardContextTime(ctx, 5000)).toBeCloseTo(10.1, 6);
  });

  it('falls back to currentTime minus the reported latency', () => {
    expect(heardContextTime({ currentTime: 3, outputLatency: 0.04, baseLatency: 0.01 }, 0)).toBeCloseTo(2.95, 6);
  });

  it('holds the start offset until the first sample is heard and clamps to the song end', () => {
    expect(songPositionAt(4.9, 5, 30, 240)).toBe(30);
    expect(songPositionAt(6.5, 5, 30, 240)).toBeCloseTo(31.5, 6);
    expect(songPositionAt(500, 5, 30, 240)).toBe(240);
  });

  it('lists the beats inside a window', () => {
    expect(beatsInWindow(0, 2.01, 0.5)).toEqual([0, 1, 2, 3, 4]);
    expect(beatsInWindow(0.6, 1.4, 0.5)).toEqual([2]);
    expect(beatsInWindow(1, 1, 0.5)).toEqual([]);
  });

  it('mixes stems like the composite: mute wins, solo isolates', () => {
    const gains = stemGains([
      { id: 'a', muted: false, solo: true, volume: 0.8 },
      { id: 'b', muted: false, solo: false, volume: 1 },
      { id: 'c', muted: true, solo: true, volume: 1 },
    ]);
    expect([...gains.entries()]).toEqual([['a', 0.8], ['b', 0], ['c', 0]]);
  });
});

describe('playhead store', () => {
  it('notifies subscribers only on real changes', () => {
    const store = createPlayheadStore();
    const seen: number[] = [];
    const unsubscribe = store.subscribe((s) => seen.push(s));
    store.set(1);
    store.set(1);
    store.set(Number.NaN);
    store.set(2);
    unsubscribe();
    store.set(3);
    expect(seen).toEqual([1, 2]);
    expect(store.get()).toBe(3);
  });

  it('quantizes to a step', () => {
    expect(quantizeSeconds(1.049, 1 / 30)).toBeCloseTo(1.0333, 3);
    expect(quantizeSeconds(1.049, 0)).toBe(1.049);
  });
});

describe('follow playhead', () => {
  const viewport = { startSeconds: 10, visibleDurationSeconds: 10, zoomFactor: 24 };
  it('turns the page when the playhead crosses the edge from inside', () => {
    expect(followPlayheadViewport(viewport, 18.9, 19.02, 240)).toEqual({ ...viewport, startSeconds: 18.02 });
  });
  it('leaves the view alone when the playhead was already outside (user panned away)', () => {
    expect(followPlayheadViewport(viewport, 30, 30.02, 240)).toBeNull();
  });
  it('does nothing when the whole song is visible', () => {
    expect(followPlayheadViewport({ startSeconds: 0, visibleDurationSeconds: 240, zoomFactor: 1 }, 200, 230, 240)).toBeNull();
  });
  it('clamps at the end of the song', () => {
    expect(followPlayheadViewport(viewport, 18.9, 239, 240)?.startSeconds).toBe(230);
  });
});

class FakeParam {
  value = 1;
  setTargetAtTime(v: number) { this.value = v; }
  cancelScheduledValues() {}
  setValueAtTime(v: number) { this.value = v; }
  exponentialRampToValueAtTime() {}
}
class FakeNode {
  gain = new FakeParam();
  frequency = new FakeParam();
  type = '';
  connect() {}
  disconnect() {}
}
class FakeSource extends FakeNode {
  static started: { when: number; offset: number }[] = [];
  buffer: unknown = null;
  stopped = false;
  start(when: number, offset = 0) { FakeSource.started.push({ when, offset }); }
  stop() { this.stopped = true; }
}
class FakeContext {
  static instances: FakeContext[] = [];
  currentTime = 100;
  state = 'running';
  destination = new FakeNode();
  sources: FakeSource[] = [];
  gains: FakeNode[] = [];
  constructor() { FakeContext.instances.push(this); }
  createGain() { const g = new FakeNode(); this.gains.push(g); return g; }
  createOscillator() { return Object.assign(new FakeNode(), { start() {}, stop() {} }); }
  createBufferSource() { const s = new FakeSource(); this.sources.push(s); return s; }
  getOutputTimestamp() { return { contextTime: this.currentTime, performanceTime: performance.now() }; }
  resume() { return Promise.resolve(); }
  close() { return Promise.resolve(); }
}

describe('PlaybackEngine', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    FakeContext.instances = [];
    FakeSource.started = [];
  });
  const buffer = (duration: number) => ({ duration }) as AudioBuffer;

  function setup() {
    vi.stubGlobal('AudioContext', FakeContext);
    const engine = new PlaybackEngine(new MetronomeEngine());
    engine.setDuration(240);
    engine.setTracks([{ id: 'a', buffer: buffer(240), gain: 1 }, { id: 'b', buffer: buffer(240), gain: 1 }]);
    return engine;
  }

  it('starts every track at the same context time and offset', () => {
    const engine = setup();
    engine.play(12);
    expect(FakeSource.started).toEqual([{ when: 100, offset: 12 }, { when: 100, offset: 12 }]);
    expect(engine.isPlaying).toBe(true);
  });

  it('reports the heard position from the audio clock', () => {
    const engine = setup();
    engine.play(12);
    FakeContext.instances[0].currentTime = 101.5;
    expect(engine.position()).toBeCloseTo(13.5, 2);
    expect(engine.pause()).toBeCloseTo(13.5, 2);
    expect(engine.position()).toBeCloseTo(13.5, 2);
  });

  it('changes gains without restarting sources when only the mix changes', () => {
    const engine = setup();
    engine.play(0);
    const ctx = FakeContext.instances[0];
    const sourcesBefore = ctx.sources.length;
    engine.setTracks([{ id: 'a', buffer: (ctx.sources[0].buffer as AudioBuffer), gain: 0 }, { id: 'b', buffer: (ctx.sources[1].buffer as AudioBuffer), gain: 0.5 }]);
    expect(ctx.sources.length).toBe(sourcesBefore);
    expect(ctx.gains.slice(-2).map((g) => g.gain.value)).toEqual([0, 0.5]);
  });

  it('restarts sources at the new spot on seek while playing', () => {
    const engine = setup();
    engine.play(0);
    const ctx = FakeContext.instances[0];
    ctx.currentTime = 102;
    engine.seek(60);
    expect(ctx.sources.slice(0, 2).every((s) => s.stopped)).toBe(true);
    expect(FakeSource.started.slice(-2)).toEqual([{ when: 102, offset: 60 }, { when: 102, offset: 60 }]);
    expect(engine.position()).toBeCloseTo(60, 2);
  });

  it('schedules the music right after a count-in', () => {
    const engine = setup();
    const start = engine.scheduleCountIn(4, 0.5, (i) => i === 0);
    expect(start).toBeCloseTo(100.03 + 2, 6);
    engine.play(0, start!);
    expect(FakeSource.started[0].when).toBeCloseTo(102.03, 6);
    expect(engine.position()).toBe(0);
  });

  it('clicks on the detected beats, not on a fixed BPM counted from 0 s', () => {
    vi.useFakeTimers();
    const clicks: { downbeat: boolean; when: number }[] = [];
    const metronome = new MetronomeEngine();
    metronome.playClick = (downbeat: boolean, when?: number) => { clicks.push({ downbeat, when: when ?? -1 }); return () => {}; };
    vi.stubGlobal('AudioContext', FakeContext);
    vi.stubGlobal('window', globalThis);
    const engine = new PlaybackEngine(metronome);
    engine.setDuration(240);
    // 120 BPM grid whose first beat is at 0.37 s, downbeat every 4 beats.
    const beats = Array.from({ length: 40 }, (_, i) => ({ time: 0.37 + i * 0.5, downbeat: i % 4 === 0 }));
    engine.setMetronome({ secondsPerBeat: 0.5, beatsPerBar: 4, beats });
    engine.play(1);
    const ctx = FakeContext.instances[0];
    for (let step = 0; step < 120; step++) { ctx.currentTime += 0.025; vi.advanceTimersByTime(25); }
    // Started at song 1.0 s (context 100): the next beat is 1.37 s, heard at context 100.37.
    expect(clicks[0].when).toBeCloseTo(100.37, 6);
    expect(clicks.map((c) => c.when)).toEqual(clicks.map((_, i) => expect.closeTo(100.37 + i * 0.5, 6)));
    expect(clicks.find((c) => c.downbeat)!.when).toBeCloseTo(101.37, 6); // beat 4 at song 2.37 s
    engine.pause();
    vi.useRealTimers();
  });
});
