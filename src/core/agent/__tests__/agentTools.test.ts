import { describe, expect, it, vi } from 'vitest';
import type { BeatGridPoint, ExportConfiguration, Marker } from '../../../types/cueforge';
import { AGENT_TOOLS, AgentToolError, runAgentTool, timeOfBarBeat, type AgentHost, type AgentState } from '../agentTools';
import { startAgentBridge } from '../agentBridge';

const config: ExportConfiguration = {
  songTitle: 'Grande Eres', ma3Version: '2.5.x', sequenceId: 101, sequenceName: 'Grande Eres', timecodeId: 101,
  timecodeName: 'Grande Eres', macroId: 101, frameRate: 30, timecodeOffsetSeconds: 3600, latencyCompensationMs: 0,
  executionMode: 'Goto(Status)', allowOverwriteExistingObjects: false, songDurationSeconds: 60,
};

const cue = (id: string, t: number, extra: Partial<Marker> = {}): Marker => ({
  id, label: id, timestampSeconds: t, category: 'Hit', origin: 'manual', confirmed: true, exportEnabled: true,
  fadeInSeconds: 0, delaySeconds: 0, ...extra,
});

// 120 BPM in 4/4: a beat every 0.5 s, a bar every 2 s.
const grid: BeatGridPoint[] = Array.from({ length: 120 }, (_, i) => ({
  id: 'b' + i, timestampSeconds: i * 0.5, bar: Math.floor(i / 4) + 1, beat: (i % 4) + 1, bpm: 120,
}));

function makeHost(overrides: Partial<AgentState> = {}) {
  let state: AgentState = {
    project: { id: 'p1', name: 'Grande Eres' }, audioFileName: 'song.wav', durationSeconds: 60, bpm: 120,
    timeSignature: { beats: 4, unit: 4 },
    markers: [cue('intro', 0, { category: 'Structure' }), cue('hit', 8.1), cue('off', 20, { exportEnabled: false })],
    beatGrid: grid,
    sections: [{ start: 0, end: 16, label: 'Intro' }, { start: 16, end: 60, label: 'Verse' }],
    suggestions: [{ id: 's1', timestampSeconds: 30, band: 'low', energyScore: 0.9, suggestedLabel: 'Drop', suggestedCategory: 'Hit', suggestedFadeIn: 0, suggestedDelay: 0, sectionKind: 'drop', explanation: 'Kick comes back' }],
    config, playheadSeconds: 4, isPlaying: false, canUndo: true, canRedo: false,
    ...overrides,
  };
  const host: AgentHost & { notes: string[] } = {
    notes: [],
    state: () => state,
    setMarkers: (update) => { state = { ...state, markers: update(state.markers) }; },
    deleteMarkers: (ids) => { state = { ...state, markers: state.markers.filter((m) => !ids.has(m.id)) }; },
    acceptSuggestions: vi.fn(), dismissSuggestions: vi.fn(), renameSection: vi.fn(), setBpm: vi.fn(),
    setTimeSignature: vi.fn(), setConfig: vi.fn(), play: vi.fn(), pause: vi.fn(), seek: vi.fn(), stepHistory: vi.fn(),
    listProjects: async () => [{ id: 'p1', name: 'Grande Eres', updatedAt: '', cues: 3, durationSeconds: 60, bpm: 120 }],
    openProject: vi.fn(async () => {}),
    notify: (text) => { host.notes.push(text); },
  };
  return host;
}

describe('agent tools', () => {
  it('runs every tool in the MCP tool list', async () => {
    for (const { name } of AGENT_TOOLS) {
      const error = await runAgentTool(makeHost(), name, {}).then(() => null, (e: Error) => e);
      expect(error?.message ?? '').not.toMatch(/Unknown tool/);
    }
  });

  it('lists cues with cue numbers, bar.beat and section', async () => {
    const out = await runAgentTool(makeHost(), 'list_cues', {}) as { cues: Record<string, unknown>[] };
    expect(out.cues.map((c) => [c.id, c.cue, c.barBeat, c.section, c.exports])).toEqual([
      ['intro', 1, '1.1', 'Intro', true], ['hit', 2, '5.1', 'Intro', true], ['off', null, '11.1', 'Verse', false],
    ]);
    const ranged = await runAgentTool(makeHost(), 'list_cues', { from: 5, to: 10 }) as { cues: unknown[] };
    expect(ranged.cues).toHaveLength(1);
  });

  it('adds cues by time or bar and beat', async () => {
    const host = makeHost();
    const out = await runAgentTool(host, 'add_cues', { cues: [
      { label: 'Chorus', bar: 9 }, { label: 'Pickup', bar: 9, beat: 4.5 }, { label: 'Blinder', time: 12.25, category: 'Effect', fadeIn: 1 },
    ] }) as { added: Record<string, unknown>[] };
    expect(out.added.map((c) => [c.label, c.time])).toEqual([['Chorus', 16], ['Pickup', 17.75], ['Blinder', 12.25]]);
    expect(host.state().markers).toHaveLength(6);
    expect(host.state().markers.find((m) => m.label === 'Blinder')).toMatchObject({ category: 'Effect', fadeInSeconds: 1, origin: 'manual' });
    expect(host.notes).toEqual(['Agent added 3 cues']);
  });

  it('refuses bad input with a reason the agent can act on', async () => {
    const host = makeHost();
    await expect(runAgentTool(host, 'add_cues', { cues: [{ label: 'X' }] })).rejects.toThrow(/time or a bar/);
    await expect(runAgentTool(host, 'add_cues', { cues: [{ label: 'X', time: 99 }] })).rejects.toThrow(/outside the song/);
    await expect(runAgentTool(host, 'delete_cues', { ids: ['nope'] })).rejects.toThrow(AgentToolError);
    await expect(runAgentTool(host, 'update_cues', { updates: [{ id: 'hit', category: 'Lights' }] })).rejects.toThrow(/category/);
    expect(host.state().markers).toHaveLength(3);
  });

  it('updates, shifts, snaps and deletes cues', async () => {
    const host = makeHost();
    await runAgentTool(host, 'update_cues', { updates: [{ id: 'hit', label: 'Kick', fadeIn: 0.5, comment: 'big' }, { id: 'off', exportEnabled: true }] });
    expect(host.state().markers.find((m) => m.id === 'hit')).toMatchObject({ label: 'Kick', fadeInSeconds: 0.5, comment: 'big' });
    expect(host.state().markers.find((m) => m.id === 'off')?.exportEnabled).toBe(true);

    const snapped = await runAgentTool(host, 'snap_cues', {}) as { snapped: { id: string; time: number }[]; alreadyOnGrid: number };
    expect(snapped.snapped).toEqual([expect.objectContaining({ id: 'hit', time: 8 })]);
    expect(snapped.alreadyOnGrid).toBe(2);

    await runAgentTool(host, 'shift_cues', { ids: ['hit'], beats: 2 });
    expect(host.state().markers.find((m) => m.id === 'hit')?.timestampSeconds).toBe(9);
    await runAgentTool(host, 'snap_cues', { ids: ['hit'], to: 'bar' });
    expect(host.state().markers.find((m) => m.id === 'hit')?.timestampSeconds).toBe(8);

    await runAgentTool(host, 'delete_cues', { ids: ['off'] });
    expect(host.state().markers.map((m) => m.id)).toEqual(['intro', 'hit']);
  });

  it('passes suggestions, sections, tempo, export and transport to the app', async () => {
    const host = makeHost();
    const list = await runAgentTool(host, 'list_suggestions', {}) as { suggestions: Record<string, unknown>[] };
    expect(list.suggestions[0]).toMatchObject({ id: 's1', label: 'Drop', barBeat: '16.1', section: 'Verse', kind: 'drop', why: 'Kick comes back' });
    await runAgentTool(host, 'accept_suggestions', { ids: ['s1'] });
    expect(host.acceptSuggestions).toHaveBeenCalledWith(['s1']);
    await expect(runAgentTool(host, 'dismiss_suggestions', { ids: ['s9'] })).rejects.toThrow(/No suggestion/);

    await runAgentTool(host, 'rename_section', { start: 16, label: 'Verse 1' });
    expect(host.renameSection).toHaveBeenCalledWith(16, 'Verse 1');

    await runAgentTool(host, 'set_tempo', { bpm: 128, beatsPerBar: 3 });
    expect(host.setBpm).toHaveBeenCalledWith(128);
    expect(host.setTimeSignature).toHaveBeenCalledWith(3, 4);

    await runAgentTool(host, 'set_export_settings', { sequenceId: 7, timecodeStart: '02:00:00:00' });
    expect(host.setConfig).toHaveBeenCalledWith({ sequenceId: 7, timecodeOffsetSeconds: 7200 }, '02:00:00:00');
    await expect(runAgentTool(host, 'set_export_settings', { frameRate: 50 })).rejects.toThrow(/frameRate/);

    await runAgentTool(host, 'playback', { action: 'play', time: 30 });
    expect(host.play).toHaveBeenCalledWith(30);
    await runAgentTool(host, 'undo_cues', { steps: 2 });
    expect(host.stepHistory).toHaveBeenCalledTimes(2);
    await expect(runAgentTool(host, 'undo_cues', { redo: true })).rejects.toThrow(/Nothing to redo/);
  });

  it('validates the export like the Export tab', async () => {
    const ok = await runAgentTool(makeHost(), 'validate_export', {}) as { valid: boolean; exportedCues: number };
    expect(ok).toMatchObject({ valid: true, exportedCues: 2 });
    const empty = await runAgentTool(makeHost({ markers: [] }), 'validate_export', {}) as { valid: boolean; errors: string[] };
    expect(empty.valid).toBe(false);
    expect(empty.errors.length).toBeGreaterThan(0);
  });

  it('counts bars past the end of the beat grid on the tempo', () => {
    const s = makeHost({ beatGrid: grid.slice(0, 8) }).state();
    expect(timeOfBarBeat(s, 2, 1)).toBe(2);
    expect(timeOfBarBeat(s, 5, 1)).toBe(8);
  });
});

describe('agent bridge', () => {
  it('polls, runs each command and posts the answer', async () => {
    const posts: { path: string; body: Record<string, unknown> }[] = [];
    let polls = 0;
    const fetchImpl = (async (url: string, init: RequestInit) => {
      const path = url.replace('http://srv', '');
      const body = JSON.parse(String(init.body));
      posts.push({ path, body });
      if (path === '/bridge/poll') {
        polls++;
        if (polls > 1) await new Promise((_, reject) => init.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))));
        return new Response(JSON.stringify({ commands: [
          { id: '1', tool: 'list_cues', args: {} }, { id: '2', tool: 'delete_cues', args: { ids: ['nope'] } },
        ] }));
      }
      return new Response('{"ok":true}');
    }) as unknown as typeof fetch;
    const host = makeHost();
    const statuses: boolean[] = [];
    const bridge = startAgentBridge({
      baseUrl: 'http://srv', fetchImpl, settle: async () => {},
      project: () => host.state().project,
      run: (tool, args) => runAgentTool(host, tool, args),
      onStatus: (c) => statuses.push(c),
    });
    await vi.waitFor(() => expect(posts.filter((p) => p.path === '/bridge/result')).toHaveLength(2));
    bridge.stop();
    const [poll] = posts;
    expect(poll.body).toMatchObject({ wait: 0, project: { id: 'p1', name: 'Grande Eres' } });
    const results = posts.filter((p) => p.path === '/bridge/result').map((p) => p.body);
    expect(results[0]).toMatchObject({ id: '1', ok: true });
    expect((results[0].result as { cues: unknown[] }).cues).toHaveLength(3);
    expect(results[1]).toMatchObject({ id: '2', ok: false, error: expect.stringMatching(/No cue with id nope/) });
    expect(statuses).toEqual([true, false]);
  });
});
