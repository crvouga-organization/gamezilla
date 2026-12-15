// @io-wall-ok filesystem process
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  SONIC_MASTER,
  type SonicLayer,
} from '@pkgs/sounds-shared-ts/sonic-identity';
import {
  SOUND_PRESETS,
  type SoundPresetName,
} from '@pkgs/sounds-shared-ts/sound-presets';
import ffmpegStatic from 'ffmpeg-static';
import {
  capDuration,
  finish,
  finishLoop,
  peakOf,
  SAMPLE_RATE,
  type Samples,
  scale,
  softLimit,
  toWav,
  trimLeadingSilence,
  trimTail,
} from './dsp';

export type MeasuredAudio = {
  readonly durationMs: number;
  readonly peakDecibels: number;
  readonly loudnessDecibels: number;
  readonly onsetMs: number;
  readonly tailFloorDecibels: number;
};

export function resolveFfmpegBin(): string {
  if (typeof ffmpegStatic === 'string' && existsSync(ffmpegStatic)) {
    return ffmpegStatic;
  }
  return 'ffmpeg';
}

export function hasFfmpegBin(): boolean {
  if (typeof ffmpegStatic === 'string' && existsSync(ffmpegStatic)) {
    return true;
  }
  return Bun.which('ffmpeg') !== null;
}

export function sha256Bytes(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export function sha256Text(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

export async function sha256File(filePath: string): Promise<string> {
  const bytes = new Uint8Array(await readFile(filePath));
  return sha256Bytes(bytes);
}

export async function decodeMonoPcm(filePath: string): Promise<Float32Array> {
  const formatArgs = filePath.toLowerCase().endsWith('.mp3')
    ? ['-f', 'mp3']
    : [];
  const proc = Bun.spawn(
    [
      resolveFfmpegBin(),
      '-v',
      'error',
      ...formatArgs,
      '-i',
      filePath,
      '-ac',
      '1',
      '-ar',
      String(SAMPLE_RATE),
      '-f',
      'f32le',
      'pipe:1',
    ],
    { stdout: 'pipe', stderr: 'pipe' }
  );
  const [raw, stderr, code] = await Promise.all([
    new Response(proc.stdout).arrayBuffer(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (code !== 0) {
    throw new Error(`ffmpeg decode failed for ${filePath}: ${stderr.trim()}`);
  }
  return new Float32Array(raw);
}

function toDecibels(linear: number): number {
  return linear <= 1e-9 ? -120 : 20 * Math.log10(linear);
}

function roundTenth(value: number): number {
  return Math.round(value * 10) / 10;
}

function windowedRmsDecibels(samples: Float32Array): number {
  if (samples.length === 0) return -120;
  const windowSize = Math.min(samples.length, Math.round(SAMPLE_RATE * 0.2));
  let sumSq = 0;
  for (let i = 0; i < windowSize; i += 1) {
    const s = samples[i] ?? 0;
    sumSq += s * s;
  }
  let maxMeanSq = sumSq / windowSize;
  for (let i = windowSize; i < samples.length; i += 1) {
    const entering = samples[i] ?? 0;
    const leaving = samples[i - windowSize] ?? 0;
    sumSq += entering * entering - leaving * leaving;
    const meanSq = sumSq / windowSize;
    if (meanSq > maxMeanSq) maxMeanSq = meanSq;
  }
  return toDecibels(Math.sqrt(Math.max(0, maxMeanSq)));
}

function measureOnsetMs(samples: Float32Array): number {
  const threshold = 10 ** (-45 / 20);
  for (let i = 0; i < samples.length; i += 1) {
    if (Math.abs(samples[i] ?? 0) >= threshold) {
      return Math.round((i / SAMPLE_RATE) * 1000);
    }
  }
  return Math.round((samples.length / SAMPLE_RATE) * 1000);
}

function measureTailFloorDecibels(samples: Float32Array): number {
  if (samples.length === 0) return -120;
  const tailLen = Math.min(samples.length, Math.round(SAMPLE_RATE * 0.01));
  const start = samples.length - tailLen;
  let sumSq = 0;
  for (let i = start; i < samples.length; i += 1) {
    const s = samples[i] ?? 0;
    sumSq += s * s;
  }
  return roundTenth(toDecibels(Math.sqrt(sumSq / tailLen)));
}

export async function measureAudioFile(
  filePath: string
): Promise<MeasuredAudio> {
  const samples = await decodeMonoPcm(filePath);
  const peak = peakOf(samples);
  return {
    durationMs: Math.round((samples.length / SAMPLE_RATE) * 1000),
    peakDecibels: roundTenth(toDecibels(peak)),
    loudnessDecibels: roundTenth(windowedRmsDecibels(samples)),
    onsetMs: measureOnsetMs(samples),
    tailFloorDecibels: measureTailFloorDecibels(samples),
  };
}

export async function encodeDeterministicMp3(
  samples: Samples,
  targetPath: string
): Promise<void> {
  await mkdir(path.dirname(targetPath), { recursive: true });
  const wavPath = `${targetPath}.tmp.wav`;
  const tmpMp3 = `${targetPath}.tmp.mp3`;
  await writeFile(wavPath, toWav(samples));
  const proc = Bun.spawn(
    [
      resolveFfmpegBin(),
      '-y',
      '-v',
      'error',
      '-i',
      wavPath,
      '-map_metadata',
      '-1',
      '-write_xing',
      '0',
      '-id3v2_version',
      '0',
      '-ac',
      '1',
      '-ar',
      String(SAMPLE_RATE),
      '-codec:a',
      'libmp3lame',
      '-b:a',
      '128k',
      tmpMp3,
    ],
    { stdout: 'ignore', stderr: 'pipe' }
  );
  const [stderr, code] = await Promise.all([
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  await unlink(wavPath).catch(() => undefined);
  if (code !== 0) {
    await unlink(tmpMp3).catch(() => undefined);
    throw new Error(`ffmpeg encode failed for ${targetPath}: ${stderr.trim()}`);
  }
  await rename(tmpMp3, targetPath);
}

const MP3_HEADROOM_DB = 1.0;

function applyFadeIn(samples: Float32Array, fadeInMs: number): Float32Array {
  const count = Math.min(
    samples.length,
    Math.round((fadeInMs / 1000) * SAMPLE_RATE)
  );
  if (count <= 1) return samples;
  const out = new Float32Array(samples);
  for (let i = 0; i < count; i += 1) {
    const t = i / count;
    out[i] = (out[i] ?? 0) * Math.sin((t * Math.PI) / 2);
  }
  return out;
}

function padMinimumDuration(
  samples: Float32Array,
  minMs: number
): Float32Array {
  const minSamples = Math.round((SAMPLE_RATE * minMs) / 1000);
  if (samples.length >= minSamples) return samples;
  const padded = new Float32Array(minSamples);
  padded.set(samples);
  return padded;
}

function shapeToPreset(
  raw: Float32Array,
  presetName: SoundPresetName
): Float32Array {
  const edit = SOUND_PRESETS[presetName].edit;
  const ceiling = edit.peakCeilingDb - MP3_HEADROOM_DB;
  const maxBodyMs = Math.max(80, edit.maxDurationMs - 48);
  if (edit.loop) {
    const capped = capDuration(raw, maxBodyMs);
    return finishLoop(capped, {
      loudnessDecibels: edit.targetLoudnessDb,
      ceilingDecibels: ceiling,
    });
  }
  const leading = trimLeadingSilence(raw, edit.trimThresholdDb);
  const tailed = trimTail(leading, SONIC_MASTER.tailFloorDecibels);
  const capped = capDuration(tailed, maxBodyMs);
  const fadedIn = applyFadeIn(capped, edit.fadeInMs);
  const finished = finish(fadedIn, {
    loudnessDecibels: edit.targetLoudnessDb,
    ceilingDecibels: ceiling,
    fadeOutMs: edit.fadeOutMs,
  });
  return padMinimumDuration(finished, 80);
}

export async function processAudioMaster(args: {
  readonly inputPath: string;
  readonly outputPath: string;
  readonly presetName: SoundPresetName;
}): Promise<{ readonly measured: MeasuredAudio; readonly sha256: string }> {
  const raw = await decodeMonoPcm(args.inputPath);
  const edit = SOUND_PRESETS[args.presetName].edit;
  const ceiling = edit.peakCeilingDb - MP3_HEADROOM_DB;
  let rendered = shapeToPreset(raw, args.presetName);
  let measured: MeasuredAudio = {
    durationMs: 0,
    peakDecibels: -120,
    loudnessDecibels: -120,
    onsetMs: 0,
    tailFloorDecibels: -120,
  };
  for (let pass = 0; pass < 6; pass += 1) {
    await encodeDeterministicMp3(rendered, args.outputPath);
    measured = await measureAudioFile(args.outputPath);
    const overPeak = measured.peakDecibels > edit.peakCeilingDb;
    const deltaDb = edit.targetLoudnessDb - measured.loudnessDecibels;
    const withinLoudness =
      Math.abs(deltaDb) <= SONIC_MASTER.loudnessToleranceDecibels - 0.3;
    if (!overPeak && withinLoudness) break;
    const clampedDb = Math.max(-12, Math.min(8, deltaDb));
    const adjustDb = overPeak
      ? Math.min(clampedDb, ceiling - measured.peakDecibels)
      : clampedDb;
    const desiredGain = 10 ** (adjustDb / 20);
    if (Math.abs(desiredGain - 1) < 0.01) break;
    rendered = softLimit(scale(rendered, desiredGain), ceiling);
  }
  const sha256 = await sha256File(args.outputPath);
  return { measured, sha256 };
}

export function audioQualityViolations(
  measured: MeasuredAudio,
  presetName: SoundPresetName
): readonly string[] {
  const preset = SOUND_PRESETS[presetName];
  const edit = preset.edit;
  const violations: string[] = [];
  if (measured.durationMs <= 0) {
    violations.push('Audio file decoded to zero duration.');
  }
  if (measured.durationMs > edit.maxDurationMs) {
    violations.push(
      `Duration ${String(measured.durationMs)}ms exceeds preset max ${String(edit.maxDurationMs)}ms.`
    );
  }
  if (measured.peakDecibels > edit.peakCeilingDb) {
    violations.push(
      `Peak ${String(measured.peakDecibels)} dBFS exceeds ceiling ${String(edit.peakCeilingDb)} dBFS.`
    );
  }
  const loudnessDelta = Math.abs(
    measured.loudnessDecibels - edit.targetLoudnessDb
  );
  if (loudnessDelta > SONIC_MASTER.loudnessToleranceDecibels) {
    violations.push(
      `Loudness ${String(measured.loudnessDecibels)} dB deviates from target ${String(edit.targetLoudnessDb)} dB (tolerance ${String(SONIC_MASTER.loudnessToleranceDecibels)} dB).`
    );
  }
  const maxOnsetMs = edit.loop ? 500 : 120;
  if (measured.onsetMs > maxOnsetMs) {
    violations.push(
      `Leading silence onset ${String(measured.onsetMs)}ms exceeds ${String(maxOnsetMs)}ms.`
    );
  }
  if (!edit.loop && measured.tailFloorDecibels > -24) {
    violations.push(
      `Abrupt tail detected: last 10ms RMS is ${String(measured.tailFloorDecibels)} dBFS (expected <= -24 dBFS).`
    );
  }
  return violations;
}

export type LayerCheck = SonicLayer;
