// Model registry and download cache. Models are fetched once from Hugging Face and kept in
// the browser's Cache Storage, which is available in both windows and workers.

export type ModelId = 'beat-this' | 'linkseg-7c';

export interface ModelInfo {
  id: ModelId;
  url: string;
  /** Approximate size, used for progress when the server sends no length. */
  approxBytes: number;
  /** Smallest plausible size: anything smaller is an error page or an interrupted download. */
  minBytes: number;
  license: string;
  credit: string;
}

// Beat This! final0 (MIT, Foscarin, Schlüter & Widmer, ISMIR 2024), static 1500-frame ONNX export
// by musetric. Other public exports were traced at one length and give wrong beats on others.
// LinkSeg 7-class ONNX (CC-BY 4.0, Buisson, McFee & Essid, ISMIR 2024), port by elicwhite.
export const MODELS: Record<ModelId, ModelInfo> = {
  'beat-this': {
    id: 'beat-this',
    url: 'https://huggingface.co/musetric/beat-this-onnx/resolve/main/beat_this.onnx',
    approxBytes: 190_649_026,
    minBytes: 100_000_000,
    license: 'MIT',
    credit: 'Beat This! (Foscarin, Schlüter, Widmer, ISMIR 2024)',
  },
  'linkseg-7c': {
    id: 'linkseg-7c',
    url: 'https://huggingface.co/elicwhite/linkseg-7c-onnx/resolve/main/linkseg_7c.onnx',
    approxBytes: 1_574_039,
    minBytes: 1_000_000,
    license: 'CC-BY 4.0',
    credit: 'LinkSeg (Buisson, McFee, Essid, ISMIR 2024)',
  },
};

const CACHE_NAME = 'cueforge-models-v1';

export interface DownloadProgress { model: ModelId; loaded: number; total: number; phase: 'connecting' | 'downloading' | 'cached' }

function looksLikeModel(bytes: Uint8Array, minBytes: number): boolean {
  if (bytes.byteLength < minBytes) return false;
  let i = 0;
  while (i < bytes.length && (bytes[i] === 0x20 || bytes[i] === 0x0a || bytes[i] === 0x0d || bytes[i] === 0x09)) i++;
  // An ONNX protobuf never starts with '<' (HTML), '{' or '[' (JSON error) or 'v' (git-lfs pointer).
  return ![0x3c, 0x7b, 0x5b, 0x76].includes(bytes[i]);
}

async function readWithProgress(response: Response, info: ModelInfo, onProgress?: (p: DownloadProgress) => void): Promise<Uint8Array> {
  const total = Number(response.headers.get('content-length')) || info.approxBytes;
  if (!response.body) return new Uint8Array(await response.arrayBuffer());
  const reader = response.body.getReader();
  const parts: Uint8Array[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    loaded += value.byteLength;
    onProgress?.({ model: info.id, loaded, total, phase: 'downloading' });
  }
  const bytes = new Uint8Array(loaded);
  let offset = 0;
  for (const part of parts) { bytes.set(part, offset); offset += part.byteLength; }
  return bytes;
}

/** Return the model bytes, from Cache Storage when present, otherwise downloading and caching them. */
export async function getModelBytes(id: ModelId, onProgress?: (p: DownloadProgress) => void): Promise<Uint8Array> {
  const info = MODELS[id];
  const cache = typeof caches !== 'undefined' ? await caches.open(CACHE_NAME).catch(() => null) : null;
  const cached = await cache?.match(info.url);
  if (cached) {
    const bytes = new Uint8Array(await cached.arrayBuffer());
    if (looksLikeModel(bytes, info.minBytes)) {
      onProgress?.({ model: id, loaded: bytes.byteLength, total: bytes.byteLength, phase: 'cached' });
      return bytes;
    }
    await cache?.delete(info.url);
  }
  onProgress?.({ model: id, loaded: 0, total: info.approxBytes, phase: 'connecting' });
  const response = await fetch(info.url);
  if (!response.ok) throw new Error(`Could not download ${info.credit} (HTTP ${response.status}).`);
  const bytes = await readWithProgress(response, info, onProgress);
  if (!looksLikeModel(bytes, info.minBytes)) {
    throw new Error(`The download of ${info.credit} was incomplete. Check your connection and try again.`);
  }
  await cache?.put(info.url, new Response(bytes, { headers: { 'content-type': 'application/octet-stream' } })).catch(() => undefined);
  return bytes;
}
