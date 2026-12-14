// Runs the ML song analysis off the main thread. Model sessions are created once per worker.

import * as ort from 'onnxruntime-web/webgpu';
import { analyzeSong, AnalysisProgress, PartialSongAnalysis, SongAnalysis } from './musicAnalysis';
import { DownloadProgress, getModelBytes, ModelId } from './modelStore';

export type Backend = 'webgpu' | 'wasm';
export type WorkerRequest = { type: 'analyze'; id: number; wave: Float32Array; sensitivity: number; allowWebGpu: boolean };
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
ort.env.wasm.numThreads = (self as { crossOriginIsolated?: boolean }).crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;

const sessions = new Map<string, Promise<{ session: ort.InferenceSession; backend: string }>>();

async function createSession(bytes: Uint8Array, allowWebGpu: boolean) {
  if (allowWebGpu && 'gpu' in navigator && (navigator as Navigator & { gpu?: unknown }).gpu) {
    try {
      return { session: await ort.InferenceSession.create(bytes, { executionProviders: ['webgpu'], graphOptimizationLevel: 'all' }), backend: 'webgpu' };
    } catch {
      // Fall back to WebAssembly: slower, same results.
    }
  }
  return { session: await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' }), backend: 'wasm' };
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
    const [beat, seg] = await Promise.all([session('beat-this', request.allowWebGpu, onDownload, onLoading), session('linkseg-7c', request.allowWebGpu, onDownload)]);
    check();
    const beatInput = beat.session.inputNames[0];
    const analysis = await analyzeSong(
      request.wave,
      async (chunk, frames) => {
        check();
        const out = await beat.session.run({ [beatInput]: new ort.Tensor('float32', chunk, [1, frames, 128]) });
        return { beat: out.beat.data as Float32Array, downbeat: out.downbeat.data as Float32Array };
      },
      async (mel, count) => {
        check();
        const out = await seg.session.run({ mel: new ort.Tensor('float32', mel, [count, 1, 64, 64]) });
        return { bound: out.bound.data as Float32Array, label: out.label.data as Float32Array };
      },
      { sensitivity: request.sensitivity, onPartial: (partial) => post({ type: 'partial', id, partial }), onProgress: (progress) => { check(); post({ type: 'progress', id, progress, backend: beat.backend }); } },
    );
    post({ type: 'result', id, analysis, backend: beat.backend });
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
