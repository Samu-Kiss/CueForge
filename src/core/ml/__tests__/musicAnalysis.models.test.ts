// Opt-in end-to-end check with the real ONNX models. Run with:
//   CUEFORGE_MODELS_DIR=/path/to/models CUEFORGE_AUDIO=/path/to/mono22050.f32 npx vitest run musicAnalysis.models
// Optional: CUEFORGE_STEMS=drums=/a.f32,bass=/b.f32 (mono float32 at 22050 Hz) refines with stems.
// The models dir must hold small0.onnx (or final0.onnx) and linkseg_7c.onnx.
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as ort from 'onnxruntime-web';
import { analyzeSong } from '../musicAnalysis';
import { refineWithStems, StemInput } from '../stemFusion';

const dir = process.env.CUEFORGE_MODELS_DIR;
const audio = process.env.CUEFORGE_AUDIO;

describe.skipIf(!dir || !audio)('analyzeSong with real models', () => {
  it('produces beats, sections and events', async () => {
    const beatModel = process.env.CUEFORGE_BEAT_MODEL ?? 'small0.onnx';
    const beat = await ort.InferenceSession.create(fs.readFileSync(path.join(dir!, beatModel)));
    const seg = await ort.InferenceSession.create(fs.readFileSync(path.join(dir!, 'linkseg_7c.onnx')));
    const buf = fs.readFileSync(audio!);
    const wave = new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
    const mixResult = await analyzeSong(wave,
      async (chunk, frames) => {
        const out = await beat.run({ [beat.inputNames[0]]: new ort.Tensor('float32', chunk, [1, frames, 128]) });
        return { beat: out.beat.data as Float32Array, downbeat: out.downbeat.data as Float32Array };
      },
      async (mel, count) => {
        const out = await seg.run({ mel: new ort.Tensor('float32', mel, [count, 1, 64, 64]) });
        return { bound: out.bound.data as Float32Array, label: out.label.data as Float32Array };
      });
    const stems: StemInput[] = (process.env.CUEFORGE_STEMS ?? '').split(',').filter(Boolean).map((entry) => {
      const [type, file] = entry.split('=');
      const b = fs.readFileSync(file);
      return { type: type as StemInput['type'], sampleRate: 22050, channels: [new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4)] };
    });
    const result = refineWithStems(mixResult, stems, 0.5);
    if (process.env.CUEFORGE_DUMP) fs.writeFileSync(process.env.CUEFORGE_DUMP, JSON.stringify(result, null, 1));
    console.log(JSON.stringify({ bpm: result.bpm, beats: result.beats.length, downbeats: result.downbeats.length,
      beatsPerBar: result.beatsPerBar, sections: result.sections, events: result.events }, null, 1));
    expect(result.beats.length).toBeGreaterThan(0);
  }, 300_000);
});
