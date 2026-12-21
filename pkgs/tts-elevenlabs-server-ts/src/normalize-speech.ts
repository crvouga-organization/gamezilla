// @io-wall-ok process
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { SONIC_SPEECH } from '@pkgs/sounds-shared-ts/sonic-identity';

export type NormalizeCompanionSpeechOptions = {
  readonly ffmpegPath?: string;
};

type LoudnormStats = {
  readonly input_i: string;
  readonly input_tp: string;
  readonly input_lra: string;
  readonly input_thresh: string;
  readonly target_offset: string;
};

const BASE_CHAIN = [
  'adelay=20|20',
  'afade=t=in:st=0:d=0.008:curve=qsin',
  'highpass=f=65',
] as const;

const LOUDNORM_BASE = `I=${SONIC_SPEECH.sourceLoudnessDecibels}:TP=${SONIC_SPEECH.peakCeilingDecibels}:LRA=11`;

function isFiniteNumericString(value: unknown): value is string {
  if (typeof value !== 'string' || value.trim().length === 0) return false;
  return Number.isFinite(Number(value));
}

function parseLoudnormStats(stderr: string): LoudnormStats | null {
  const match = /\{[\s\S]*?"input_i"[\s\S]*?\}/.exec(stderr);
  if (!match) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(match[0]);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) return null;
  const inputI = Reflect.get(parsed, 'input_i');
  const inputTp = Reflect.get(parsed, 'input_tp');
  const inputLra = Reflect.get(parsed, 'input_lra');
  const inputThresh = Reflect.get(parsed, 'input_thresh');
  const targetOffset = Reflect.get(parsed, 'target_offset');
  if (
    !isFiniteNumericString(inputI) ||
    !isFiniteNumericString(inputTp) ||
    !isFiniteNumericString(inputLra) ||
    !isFiniteNumericString(inputThresh) ||
    !isFiniteNumericString(targetOffset)
  )
    return null;
  return {
    input_i: inputI,
    input_tp: inputTp,
    input_lra: inputLra,
    input_thresh: inputThresh,
    target_offset: targetOffset,
  };
}

async function runFfmpeg(
  ffmpegPath: string,
  args: readonly string[],
  stdin: Uint8Array
) {
  const proc = Bun.spawn([ffmpegPath, ...args], {
    stdin,
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const [out, err, code] = await Promise.all([
    new Response(proc.stdout).arrayBuffer(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  const byteLength = out.byteLength;
  assert.nonNegativeInteger(
    byteLength,
    'ffmpeg output byteLength must be a non-negative integer'
  );
  return { out: new Uint8Array(out, 0, byteLength), err, code };
}

function buildRenderFilter(stats: LoudnormStats | null): string {
  const loudnorm =
    stats !== null
      ? `loudnorm=${LOUDNORM_BASE}:measured_I=${stats.input_i}:measured_TP=${stats.input_tp}:measured_LRA=${stats.input_lra}:measured_thresh=${stats.input_thresh}:offset=${stats.target_offset}:linear=true`
      : `loudnorm=${LOUDNORM_BASE}`;
  return [...BASE_CHAIN, loudnorm].join(',');
}

async function measureLoudnorm(
  ffmpegPath: string,
  bytes: Uint8Array
): Promise<LoudnormStats | null> {
  const measureFilter = [
    ...BASE_CHAIN,
    `loudnorm=${LOUDNORM_BASE}:print_format=json`,
  ].join(',');
  const measured = await runFfmpeg(
    ffmpegPath,
    [
      '-v',
      'info',
      '-f',
      'mp3',
      '-i',
      'pipe:0',
      '-af',
      measureFilter,
      '-f',
      'null',
      '-',
    ],
    bytes
  );
  return measured.code === 0 ? parseLoudnormStats(measured.err) : null;
}

export async function normalizeCompanionSpeech(
  bytes: Uint8Array,
  options?: NormalizeCompanionSpeechOptions
): Promise<Uint8Array> {
  const ffmpegPath = options?.ffmpegPath ?? 'ffmpeg';
  const stats = await measureLoudnorm(ffmpegPath, bytes);
  const rendered = await runFfmpeg(
    ffmpegPath,
    [
      '-v',
      'error',
      '-f',
      'mp3',
      '-i',
      'pipe:0',
      '-af',
      buildRenderFilter(stats),
      '-ac',
      '1',
      '-ar',
      '44100',
      '-codec:a',
      'libmp3lame',
      '-b:a',
      '192k',
      '-f',
      'mp3',
      'pipe:1',
    ],
    bytes
  );
  return rendered.code === 0 && rendered.out.byteLength > 0
    ? rendered.out
    : bytes;
}
