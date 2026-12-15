// @io-wall-ok environment filesystem process
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { wallClock } from '@pkgs/clock-shared-ts/wall';
import { createLogger } from '@pkgs/logger-shared-ts/logger';
import {
  SONIC_LAYERS,
  SONIC_MASTER,
  type SonicLayer,
} from '@pkgs/sounds-shared-ts/sonic-identity';
import {
  ELEVENLABS_SFX_PROMPTS,
  requestElevenLabsSfx,
} from './elevenlabs-sfx-client';
import { assetPathFor, SYNTH_RECIPES } from './synth/catalog';
import {
  capDuration,
  finish,
  SAMPLE_RATE,
  type Samples,
  toWav,
  trimLeadingSilence,
  trimTail,
} from './synth/dsp';
import { measureAsset } from './synth/measure';

const log = createLogger({ name: 'sounds:elevenlabs-sfx', now: wallClock.now });

const ROOT = path.resolve(import.meta.dir, '../../sounds-shared-ts');
const ASSETS = path.join(ROOT, 'assets');
const MANIFEST_PATH = path.join(ROOT, 'src', 'manifest.json');
const SCRATCH = path.resolve(import.meta.dir, '../.cache/elevenlabs-sfx');

async function decodeMp3Bytes(bytes: Uint8Array): Promise<Samples> {
  const proc = Bun.spawn(
    [
      'ffmpeg',
      '-v',
      'error',
      '-f',
      'mp3',
      '-i',
      'pipe:0',
      '-ac',
      '1',
      '-ar',
      String(SAMPLE_RATE),
      '-f',
      'f32le',
      '-',
    ],
    { stdin: bytes, stdout: 'pipe', stderr: 'pipe' }
  );
  const out = await new Response(proc.stdout).arrayBuffer();
  const code = await proc.exited;
  if (code !== 0 || out.byteLength === 0) {
    throw new Error('ffmpeg failed to decode ElevenLabs SFX MP3');
  }
  return new Float32Array(out);
}

async function encodeMp3(wavPath: string, mp3Path: string): Promise<void> {
  await mkdir(path.dirname(mp3Path), { recursive: true });
  const proc = Bun.spawn(
    [
      'ffmpeg',
      '-y',
      '-v',
      'error',
      '-i',
      wavPath,
      '-ac',
      '1',
      '-ar',
      String(SAMPLE_RATE),
      '-codec:a',
      'libmp3lame',
      '-qscale:a',
      '2',
      mp3Path,
    ],
    { stdout: 'pipe', stderr: 'pipe' }
  );
  const code = await proc.exited;
  if (code !== 0) {
    throw new Error(
      `ffmpeg failed encoding ${mp3Path}: ${await new Response(proc.stderr).text()}`
    );
  }
}

function masterToLayer(raw: Samples, layerName: SonicLayer): Samples {
  const spec = SONIC_LAYERS[layerName];
  const maxMs = spec.maxDurationMs - SONIC_MASTER.encoderPaddingMs;
  const trimmed = capDuration(
    trimTail(trimLeadingSilence(raw), SONIC_MASTER.tailFloorDecibels),
    maxMs
  );
  return finish(trimmed, {
    loudnessDecibels: spec.loudnessDecibels,
    ceilingDecibels: SONIC_MASTER.peakCeilingDecibels - 1,
    fadeOutMs: SONIC_MASTER.fadeOutMs,
  });
}

async function main(): Promise<void> {
  const apiKey = process.env['ELEVEN_LABS_API_KEY']?.trim();
  if (!apiKey) {
    log.info(
      'ELEVEN_LABS_API_KEY not set; skipping optional ElevenLabs SFX build-time generation.'
    );
    return;
  }

  const onlyId = process.argv
    .find((arg) => arg.startsWith('--id='))
    ?.slice('--id='.length);
  const targets = onlyId
    ? [onlyId]
    : process.argv.includes('--all')
      ? Object.keys(ELEVENLABS_SFX_PROMPTS)
      : [];
  if (targets.length === 0) {
    log.info('Pass --id=<soundId> or --all to generate ElevenLabs SFX.');
    return;
  }

  await mkdir(SCRATCH, { recursive: true });
  const manifest: Record<string, unknown>[] =
    await Bun.file(MANIFEST_PATH).json();

  for (const id of targets) {
    const prompt = ELEVENLABS_SFX_PROMPTS[id];
    const recipe = SYNTH_RECIPES.find((entry) => entry.id === id);
    if (!prompt || !recipe) {
      throw new Error(`Unknown ElevenLabs SFX target: ${id}`);
    }
    const rawBytes = await requestElevenLabsSfx(apiKey, prompt);
    const mastered = masterToLayer(
      await decodeMp3Bytes(rawBytes),
      recipe.layer
    );
    const wavPath = path.join(SCRATCH, `${id}.wav`);
    const mp3Path = path.join(ASSETS, assetPathFor(id));
    await Bun.write(wavPath, toWav(mastered));
    await encodeMp3(wavPath, mp3Path);
    const measured = await measureAsset(mp3Path);
    const existing = manifest.find((item) => item['id'] === id);
    if (existing) {
      existing['durationMs'] = measured.durationMs;
      existing['peakDecibels'] = measured.peakDecibels;
      existing['loudnessDecibels'] = measured.loudnessDecibels;
      existing['attribution'] =
        'Original sound effect generated at build time via ElevenLabs Sound Generation, released under CC0 1.0';
      existing['sourceUrl'] =
        'https://creativecommons.org/publicdomain/zero/1.0/';
      existing['sourceFile'] = `scripts/generate-elevenlabs-sfx.ts (${id})`;
    }
    log.info(
      `Generated & mastered ${id} (${String(measured.durationMs)}ms, ${String(measured.loudnessDecibels)} dB)`
    );
  }

  await Bun.write(MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`);
}

await main();
