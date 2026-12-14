// Runs the ML song analysis off the main thread. Model sessions are created once per worker.

import * as ort from 'onnxruntime-web/webgpu';
import { analyzeSong, AnalysisProgress, SongAnalysis } from './musicAnalysis';
import { DownloadProgress, getModelBytes, ModelId } from './modelStore';

export type WorkerRequest = { type: 'analyze'; id: number; wave: Float32Array; sensitivity: number };
export type WorkerResponse =
  | { type: 'download'; id: number; progress: DownloadProgress }
  | { type: 'progress'; id: number; progress: AnalysisProgress; backend?: string }
  | { type: 'result'; id: number; analysis: SongAnalysis; backend: string }
  | { type: 'error'; id: number; message: string };

// Typed loosely: the project compiles against the DOM lib, which conflicts with the webworker lib.
const ctx = self as unknown as { postMessage: (message: WorkerResponse) => void; onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null };
ort.env.wasm.numThreads = (self as { crossOriginIsolated?: boolean }).crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;

const sessions = new Map<ModelId, Promise<{ session: ort.InferenceSession; backend: string }>>();

async function createSession(bytes: Uint8Array) {
  if ('gpu' in navigator && (navigator as Navigator & { gpu?: unknown }).gpu) {
    try {
      return { session: await ort.InferenceSession.create(bytes, { executionProviders: ['webgpu'], graphOptimizationLevel: 'all' }), backend: 'webgpu' };
    } catch {
      // Fall back to WebAssembly: slower, same results.
    }
  }
  return { session: await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' }), backend: 'wasm' };
}

function session(id: ModelId, onDownload: (p: DownloadProgress) => void) {
  let pending = sessions.get(id);
  if (!pending) {
    pending = getModelBytes(id, onDownload).then(createSession);
    pending.catch(() => sessions.delete(id));
    sessions.set(id, pending);
  }
  return pending;
}

ctx.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const request = event.data;
  if (request.type !== 'analyze') return;
  const { id } = request;
  const post = (message: WorkerResponse) => ctx.postMessage(message);
  try {
    const onDownload = (progress: DownloadProgress) => post({ type: 'download', id, progress });
    const [beat, seg] = await Promise.all([session('beat-this', onDownload), session('linkseg-7c', onDownload)]);
    const beatInput = beat.session.inputNames[0];
    const analysis = await analyzeSong(
      request.wave,
      async (chunk, frames) => {
        const out = await beat.session.run({ [beatInput]: new ort.Tensor('float32', chunk, [1, frames, 128]) });
        return { beat: out.beat.data as Float32Array, downbeat: out.downbeat.data as Float32Array };
      },
      async (mel, count) => {
        const out = await seg.session.run({ mel: new ort.Tensor('float32', mel, [count, 1, 64, 64]) });
        return { bound: out.bound.data as Float32Array, label: out.label.data as Float32Array };
      },
      { sensitivity: request.sensitivity, onProgress: (progress) => post({ type: 'progress', id, progress, backend: beat.backend }) },
    );
    post({ type: 'result', id, analysis, backend: beat.backend });
  } catch (error) {
    post({ type: 'error', id, message: error instanceof Error ? error.message : String(error) });
  }
};
