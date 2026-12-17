// Runs the ML song analysis off the main thread. Model sessions are created once per worker.

import * as ort from 'onnxruntime-web/webgpu';
import { analyzeSong, AnalysisProgress, PartialSongAnalysis, SongAnalysis } from './musicAnalysis';
import { DownloadProgress, getModelBytes, ModelId } from './modelStore';
import { analyzeOnLocalServer, sectionsFromAllInOne } from './localAnalysisServer';
import { ENVELOPE_SR } from './moments/sourceEnvelopes';
// Served as plain files so ORT can start its WebAssembly threads from a real module URL.
// Bundled into this worker, ORT would spawn copies of the worker instead and hang.
import ortMjsUrl from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url';
import ortWasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url';

export type Backend = 'webgpu' | 'wasm';
export type WorkerRequest = { type: 'analyze'; id: number; wave: Float32Array; sensitivity: number; allowWebGpu: boolean; localServer?: { url: string; wave: Float32Array } };
export type WorkerResponse =
  | { type: 'download'; id: number; progress: DownloadProgress }
  | { type: 'loading-models'; id: number }
  | { type: 'partial'; id: number; partial: PartialSongAnalysis }
  | { type: 'progress'; id: number; progress: AnalysisProgress; backend?: string }
  | { type: 'result'; id: number; analysis: SongAnalysis; backend: string }
  | { type: 'error'; id: number; message: string; superseded?: boolean };

class Superseded extends Error {}

// Typed loosely: the project compiles against the DOM lib, which conflicts with the webworker lib.
const ctx = self as unknown as { postMessage: (message: WorkerResponse) => void; onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null };
// The Beat This export carries unused initializers; ORT warns about each one on load.
ort.env.logLevel = 'error';
const isolated = Boolean((self as { crossOriginIsolated?: boolean }).crossOriginIsolated);
// Threads need cross-origin isolation (COOP/COEP headers, see vite.config.ts).
ort.env.wasm.numThreads = isolated ? Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 2) - 1)) : 1;
ort.env.wasm.wasmPaths = { mjs: new URL(ortMjsUrl, self.location.href).href, wasm: new URL(ortWasmUrl, self.location.href).href };
console.info('[CueForge analysis] worker: cross-origin isolated', isolated, '- WebAssembly threads', ort.env.wasm.numThreads);

const sessions = new Map<string, Promise<{ session: ort.InferenceSession; backend: string }>>();

async function createSession(bytes: Uint8Array, allowWebGpu: boolean) {
  if (allowWebGpu && 'gpu' in navigator && (navigator as Navigator & { gpu?: unknown }).gpu) {
    try {
      return { session: await ort.InferenceSession.create(bytes, { executionProviders: ['webgpu'], graphOptimizationLevel: 'all', logSeverityLevel: 3 }), backend: 'webgpu' };
    } catch {
      // Fall back to WebAssembly: slower, same results.
    }
  }
  return { session: await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'], graphOptimizationLevel: 'all', logSeverityLevel: 3 }), backend: 'wasm' };
}

function session(id: ModelId, allowWebGpu: boolean, onDownload: (p: DownloadProgress) => void, onLoading?: () => void) {
  const key = `${id}:${allowWebGpu ? 'gpu' : 'wasm'}`;
  let pending = sessions.get(key);
  if (!pending) {
    pending = getModelBytes(id, onDownload).then((bytes) => {
      onLoading?.();
      return createSession(bytes, allowWebGpu);
    });
    pending.catch(() => sessions.delete(key));
    sessions.set(key, pending);
  }
  return pending;
}

// Requests run one at a time; a newer request makes older queued or running ones stop early.
let latestId = 0;
let queue: Promise<void> = Promise.resolve();

async function handle(request: WorkerRequest) {
  const { id } = request;
  const post = (message: WorkerResponse) => ctx.postMessage(message);
  const check = () => { if (id !== latestId) throw new Superseded('A newer analysis replaced this one.'); };
  try {
    check();
    const onDownload = (progress: DownloadProgress) => post({ type: 'download', id, progress });
    const onLoading = () => post({ type: 'loading-models', id });
    // Start the server right away: it works on the GPU while Beat This runs here.
    const server = request.localServer;
    const serverStarted = Date.now();
    const serverResult = server
      ? analyzeOnLocalServer(server.wave, 44100, { url: server.url, stemsRate: ENVELOPE_SR }).catch((error) => {
        console.warn('[CueForge analysis] local server failed, using LinkSeg:', error);
        return null;
      })
      : null;
    // LinkSeg is only needed without the local server, or if the server fails.
    const linkSeg = () => session('linkseg-7c', request.allowWebGpu, onDownload);
    const beat = await session('beat-this', request.allowWebGpu, onDownload, onLoading);
    if (!request.localServer) await linkSeg();
    check();
    const beatInput = beat.session.inputNames[0];
    let sectionsBy = '';
    const sectionSource = serverResult
      ? async (wave22k: Float32Array) => {
        // The server sends nothing until it is done; keep the page's watchdog fed meanwhile.
        const heartbeat = setInterval(() => post({ type: 'progress', id, progress: { stage: 'sections', fraction: Math.min(0.95, (Date.now() - serverStarted) / 120_000) }, backend: beat.backend }), 5000);
        try {
          const result = await serverResult;
          if (!result) return null;
          console.info(`[CueForge analysis] All-In-One on ${result.device} in ${result.seconds} s: ${result.segments.length} segments`);
          sectionsBy = ` + All-In-One (${result.device})`;
          if (result.drumHits) console.info(`[CueForge analysis] ADTOF drum hits: ${Object.entries(result.drumHits).map(([k, v]) => `${k} ${v.length}`).join(', ')}`);
          return { sections: sectionsFromAllInOne(result.segments, wave22k.length / 22050), vocals: result.vocalEnvelope ?? undefined, stems: result.stems, drumHits: result.drumHits };
        } finally {
          clearInterval(heartbeat);
        }
      }
      : undefined;
    const analysis = await analyzeSong(
      request.wave,
      async (chunk, frames) => {
        check();
        const out = await beat.session.run({ [beatInput]: new ort.Tensor('float32', chunk, [1, frames, 128]) });
        return { beat: out.beat.data as Float32Array, downbeat: out.downbeat.data as Float32Array };
      },
      async (mel, count) => {
        const seg = await linkSeg();
        check();
        const out = await seg.session.run({ mel: new ort.Tensor('float32', mel, [count, 1, 64, 64]) });
        return { bound: out.bound.data as Float32Array, label: out.label.data as Float32Array };
      },
      { sensitivity: request.sensitivity, sectionSource, onPartial: (partial) => post({ type: 'partial', id, partial }), onProgress: (progress) => { check(); post({ type: 'progress', id, progress, backend: beat.backend }); } },
    );
    post({ type: 'result', id, analysis, backend: beat.backend + sectionsBy });
  } catch (error) {
    post({ type: 'error', id, message: error instanceof Error ? error.message : String(error), superseded: error instanceof Superseded });
  }
}

ctx.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const request = event.data;
  if (request.type !== 'analyze') return;
  latestId = request.id;
  queue = queue.then(() => handle(request));
};
