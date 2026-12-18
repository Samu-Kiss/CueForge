import { describe, expect, it, vi } from 'vitest';
import {
  TIMECODE_OUT_STORAGE_KEY,
  isValidTimecodeHost,
  loadTimecodeOutSettings,
  sendTimecodeOut,
  timecodeOutRequest,
} from '../timecodeOutput';

const playing = { playing: true, position: 12.5, frameRate: 25 as const, offsetSeconds: 3600 };

describe('timecode out', () => {
  it('validates destination hosts', () => {
    expect(isValidTimecodeHost('127.0.0.1')).toBe(true);
    expect(isValidTimecodeHost(' 2.255.255.255 ')).toBe(true);
    expect(isValidTimecodeHost('300.1.1.1')).toBe(false);
    expect(isValidTimecodeHost('http://x')).toBe(false);
  });

  it('loads saved settings and falls back on bad ones', () => {
    const store = (value: string | null) => ({ getItem: (key: string) => (key === TIMECODE_OUT_STORAGE_KEY ? value : null) });
    expect(loadTimecodeOutSettings(store(JSON.stringify({ enabled: true, host: '10.0.0.5' })))).toEqual({ enabled: true, host: '10.0.0.5' });
    expect(loadTimecodeOutSettings(store(JSON.stringify({ enabled: true, host: 'bad host!' })))).toEqual({ enabled: true, host: '127.0.0.1' });
    expect(loadTimecodeOutSettings(store('{nope'))).toEqual({ enabled: false, host: '127.0.0.1' });
  });

  it('only plays when enabled, with increasing sequence numbers', () => {
    const a = timecodeOutRequest({ enabled: false, host: '127.0.0.1' }, playing);
    const b = timecodeOutRequest({ enabled: true, host: '127.0.0.1' }, playing);
    expect(a.playing).toBe(false);
    expect(b).toMatchObject({ playing: true, position: 12.5, fps: 25, offset: 3600, host: '127.0.0.1' });
    expect(b.seq).toBeGreaterThan(a.seq);
  });

  it('reports the server state', async () => {
    const ok = vi.fn().mockResolvedValue(new Response(JSON.stringify({ timecode: '01:00:12:12', packets: 3, error: null }), { status: 200 }));
    expect(await sendTimecodeOut('', { enabled: true, host: '127.0.0.1' }, playing, ok)).toEqual({ kind: 'sending', timecode: '01:00:12:12', packets: 3 });
    expect(ok.mock.calls[0][0]).toBe('/timecode');

    const down = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    expect((await sendTimecodeOut('', { enabled: true, host: '127.0.0.1' }, playing, down)).kind).toBe('offline');

    const old = vi.fn().mockResolvedValue(new Response('{}', { status: 404 }));
    expect((await sendTimecodeOut('', { enabled: true, host: '127.0.0.1' }, playing, old)).kind).toBe('offline');

    const blocked = vi.fn().mockResolvedValue(new Response(JSON.stringify({ timecode: '01:00:00:00', error: 'Network is unreachable' }), { status: 200 }));
    expect((await sendTimecodeOut('', { enabled: true, host: '9.9.9.9' }, playing, blocked)).kind).toBe('error');
  });
});
