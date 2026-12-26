// Optional local analysis server (tools/analysis-server): runs All-In-One on the user's own
// computer, on the NVIDIA GPU when it has one, and returns labelled song sections that are far
// better than the in-browser LinkSeg model. When it is not running, CueForge uses LinkSeg.

import type { DrumHits } from './moments/sourceEnvelopes';

export const LOCAL_ANALYSIS_URL = 'http://127.0.0.1:8765';

export interface LocalServerHealth { ok: boolean; version: number; device: string; gpu?: string | null; busy?: boolean; drums?: boolean }
export interface AllInOneSegment { start: number; end: number; label: string }
export interface LocalAnalysisResult {
  device: string;
  separated: boolean;
  seconds: number;
  duration: number;
  segments: AllInOneSegment[];
  beats: number[];
  downbeats: number[];
  vocalEnvelope?: { fps: number; values: number[] } | null;
  /** The separated parts at `stemsRate`, when asked for. */
  stems?: Partial<Record<'drums' | 'bass' | 'other' | 'vocals', Float32Array>>;
  /** Drum hits by class (kick, snare, tom, hihat, cymbal) when the server has ADTOF installed. */
  drumHits?: DrumHits | null;
}

/** All-In-One (Harmonix) labels -> CueForge section names. */
const LABELS: Record<string, string> = {
  intro: 'Intro',
  verse: 'Verse',
  chorus: 'Chorus',
  bridge: 'Bridge',
  inst: 'Instrumental',
  solo: 'Solo',
  outro: 'Outro',
  break: 'Breakdown',
};

export const LOCAL_SERVER_OPT_IN_KEY = 'cueforge.localAnalysisServer';

/**
 * Only look for the local server where it can answer: when CueForge itself runs on this computer,
 * or when the user turned it on (localStorage `cueforge.localAnalysisServer` = `on`). On a public
 * host, a request to 127.0.0.1 makes Chrome ask for local network access, so we do not send it
 * unless asked.
 */
export function localServerEnabled(
  hostname: string = typeof location === 'undefined' ? '' : location.hostname,
  optIn: string | null = readOptIn(),
): boolean {
  if (optIn === 'off') return false;
  if (optIn === 'on') return true;
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]' || hostname.endsWith('.localhost');
}

function readOptIn(): string | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage.getItem(LOCAL_SERVER_OPT_IN_KEY);
  } catch {
    return null;
  }
}

/** Is the local server up? Answers quickly (null) when nothing listens on the port. */
export async function probeLocalServer(url = LOCAL_ANALYSIS_URL, timeoutMs = 1500): Promise<LocalServerHealth | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${url}/health`, { signal: controller.signal, mode: 'cors' });
    if (!response.ok) return null;
    const health = (await response.json()) as LocalServerHealth;
    return health.ok ? health : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** [u32 header length][JSON header][float32 samples of each source, in header order]. */
export function encodeAnalyzeBody(sampleRate: number, sources: { name: string; samples: Float32Array }[], extra: Record<string, unknown> = {}): Uint8Array {
  const header = new TextEncoder().encode(JSON.stringify({ sampleRate, ...extra, sources: sources.map((s) => ({ name: s.name, length: s.samples.length })) }));
  const total = 4 + header.length + sources.reduce((n, s) => n + s.samples.length * 4, 0);
  const body = new Uint8Array(total);
  new DataView(body.buffer).setUint32(0, header.length, true);
  body.set(header, 4);
  let offset = 4 + header.length;
  for (const source of sources) {
    // Float32Array is little-endian on every platform browsers run on.
    body.set(new Uint8Array(source.samples.buffer, source.samples.byteOffset, source.samples.byteLength), offset);
    offset += source.samples.byteLength;
  }
  return body;
}

export async function analyzeOnLocalServer(
  wave: Float32Array,
  sampleRate: number,
  options: { url?: string; signal?: AbortSignal; progressId?: string; stemsRate?: number } = {},
): Promise<LocalAnalysisResult> {
  const body = encodeAnalyzeBody(sampleRate, [{ name: 'mix', samples: wave }], { stemsRate: options.stemsRate, progressId: options.progressId });
  const response = await fetch(`${options.url ?? LOCAL_ANALYSIS_URL}/analyze`, {
    method: 'POST',
    mode: 'cors',
    headers: { 'Content-Type': 'application/octet-stream' },
    body,
    signal: options.signal,
  });
  if (response.ok && response.headers.get('Content-Type')?.includes('octet-stream')) return decodeAnalyzeResponse(await response.arrayBuffer());
  const payload = await response.json().catch(() => ({ error: `HTTP ${response.status}` }));
  if (!response.ok) throw new Error(`Local analysis server: ${(payload as { error?: string }).error ?? response.status}`);
  return payload as LocalAnalysisResult;
}

/** [u32 JSON length][JSON with stems: [{name, length, scale}]][int16 samples of each stem]. */
export function decodeAnalyzeResponse(buffer: ArrayBuffer): LocalAnalysisResult {
  const view = new DataView(buffer);
  const headLength = view.getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, headLength))) as LocalAnalysisResult & { stems?: unknown };
  const list = (head.stems as unknown as { name: string; length: number; scale: number }[] | undefined) ?? [];
  const stems: NonNullable<LocalAnalysisResult['stems']> = {};
  let offset = 4 + headLength;
  for (const { name, length, scale } of list) {
    const out = new Float32Array(length);
    for (let i = 0; i < length; i++) out[i] = view.getInt16(offset + 2 * i, true) * scale;
    offset += 2 * length;
    if (name === 'drums' || name === 'bass' || name === 'other' || name === 'vocals') stems[name] = out;
  }
  return { ...head, stems };
}

/**
 * All-In-One segments as CueForge sections. Its "start"/"end" markers (silence before and after the
 * music) join the neighbouring section when shorter than a second and become "Silence" otherwise.
 */
export function sectionsFromAllInOne(segments: AllInOneSegment[], duration: number): AllInOneSegment[] {
  const out: AllInOneSegment[] = [];
  for (const segment of segments) {
    const start = Math.max(0, segment.start);
    const end = Math.min(duration, segment.end);
    if (end - start <= 0.01) continue;
    const silent = segment.label === 'start' || segment.label === 'end';
    if (silent && end - start < 1) {
      if (out.length) out[out.length - 1].end = end;
      else out.push({ start, end, label: '' });
      continue;
    }
    const label = silent ? 'Silence' : LABELS[segment.label] ?? segment.label.charAt(0).toUpperCase() + segment.label.slice(1);
    if (out.length && out[out.length - 1].label === '') out[out.length - 1] = { start: out[out.length - 1].start, end, label };
    else out.push({ start, end, label });
  }
  if (out.length && out[out.length - 1].label === '') out[out.length - 1].label = 'Intro';
  if (out.length) {
    out[0].start = 0;
    out[out.length - 1].end = duration;
  }
  return out.length ? out : [{ start: 0, end: duration, label: 'Song' }];
}
