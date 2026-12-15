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
import { CURATED_BOARD } from './curate/board';
import { CURATED_GAMES } from './curate/games';
import {
  CURATED_UI,
  type CuratedSpec,
  PACKS,
  type SampleLayer,
} from './curate/ui';
import { assetPathFor, SYNTH_RECIPES } from './synth/catalog';
import {
  capDuration,
  finish,
  finishLoop,
  mix,
  peakOf,
  resample,
  SAMPLE_RATE,
  type Samples,
  scale,
  toWav,
  trimLeadingSilence,
  trimTail,
} from './synth/dsp';
import { type Recipe, renderRecipe } from './synth/kit';
import { measureAsset } from './synth/measure';

const log = createLogger({ name: 'sounds:curate', now: wallClock.now });

const ROOT = path.resolve(import.meta.dir, '../../sounds-shared-ts');
const ASSETS = path.join(ROOT, 'assets');
const MANIFEST_PATH = path.join(ROOT, 'src', 'manifest.json');
const SCRATCH = path.resolve(import.meta.dir, '../.cache/curate');
const MP3_HEADROOM_DB = 1.0;

const CURATED: Readonly<Record<string, CuratedSpec>> = {
  ...CURATED_UI,
  ...CURATED_GAMES,
  ...CURATED_BOARD,
};

const SYNTHESIS_ATTRIBUTION =
  'Original synthesis from this repository, released under CC0 1.0';
const SYNTHESIS_LICENSE_URL =
  'https://creativecommons.org/publicdomain/zero/1.0/';

async function decodeSample(filePath: string): Promise<Samples> {
  const proc = Bun.spawn(
    [
      'ffmpeg',
      '-v',
      'error',
      '-i',
      filePath,
      '-ac',
      '1',
      '-ar',
      String(SAMPLE_RATE),
      '-f',
      'f32le',
      '-',
    ],
    { stdout: 'pipe', stderr: 'pipe' }
  );
  const bytes = await new Response(proc.stdout).arrayBuffer();
  const code = await proc.exited;
  if (code !== 0 || bytes.byteLength === 0) {
    throw new Error(`ffmpeg could not decode ${filePath}`);
  }
  return new Float32Array(bytes);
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
      `ffmpeg failed for ${mp3Path}: ${await new Response(proc.stderr).text()}`
    );
  }
}

function unitPeak(samples: Samples): Samples {
  return scale(samples, 1 / Math.max(1e-6, peakOf(samples)));
}

async function decodeSampleLayer(
  id: string,
  item: SampleLayer,
  packsDir: string
): Promise<{
  readonly samples: Samples;
  readonly offsetMs: number;
  readonly gain: number;
}> {
  const fullPath = path.join(packsDir, item.file);
  if (!(await Bun.file(fullPath).exists())) {
    throw new Error(`Missing curated CC0 sample for ${id}: ${fullPath}`);
  }
  const trimmed = trimLeadingSilence(await decodeSample(fullPath));
  const pitched = item.rate ? resample(trimmed, item.rate) : trimmed;
  const bounded = item.maxMs ? capDuration(pitched, item.maxMs) : pitched;
  return {
    samples: unitPeak(bounded),
    offsetMs: item.offsetMs ?? 0,
    gain: item.gain ?? 1,
  };
}

async function buildRawSamples(
  recipe: Recipe,
  curated: CuratedSpec | undefined,
  packsDir: string
): Promise<Samples> {
  if (curated === undefined) {
    return renderRecipe(recipe, { detuneCents: 0, seedOffset: 0 });
  }
  const layers = await Promise.all(
    curated.samples.map((item) => decodeSampleLayer(recipe.id, item, packsDir))
  );
  if ((curated.synthGain ?? 0) > 0) {
    const synth = renderRecipe(recipe, { detuneCents: 0, seedOffset: 0 });
    layers.push({
      samples: unitPeak(synth),
      offsetMs: curated.synthOffsetMs ?? 0,
      gain: curated.synthGain ?? 1,
    });
  }
  return mix(layers);
}

function masterForLayer(
  raw: Samples,
  layerName: SonicLayer,
  loudnessDecibels: number,
  ceilingDecibels = SONIC_MASTER.peakCeilingDecibels - MP3_HEADROOM_DB
): Samples {
  const spec = SONIC_LAYERS[layerName];
  const maxMs = spec.maxDurationMs - SONIC_MASTER.encoderPaddingMs;
  if (layerName === 'music') {
    return finishLoop(capDuration(raw, maxMs), {
      loudnessDecibels,
      ceilingDecibels,
    });
  }
  const trimmed = capDuration(
    trimTail(raw, SONIC_MASTER.tailFloorDecibels),
    maxMs
  );
  return finish(trimmed, {
    loudnessDecibels,
    ceilingDecibels,
    fadeOutMs: SONIC_MASTER.fadeOutMs,
  });
}

function provenanceFor(recipe: Recipe, curated: CuratedSpec | undefined) {
  if (curated === undefined || curated.samples.length === 0) {
    return {
      attribution: SYNTHESIS_ATTRIBUTION,
      sourceUrl: SYNTHESIS_LICENSE_URL,
      sourceFile: `scripts/synth recipe ${recipe.id}`,
    };
  }
  const uniquePacks = [...new Set(curated.samples.map((s) => s.pack))];
  const packNames = uniquePacks.map((p) => PACKS[p].name).join(' + ');
  const primaryPack = uniquePacks[0] ?? 'interface';
  const files = curated.samples.map((s) => path.basename(s.file)).join(' + ');
  const layered =
    (curated.synthGain ?? 0) > 0
      ? ' layered with original D-major synthesis'
      : '';
  return {
    attribution: `${packNames} (CC0 1.0)${layered}`,
    sourceUrl: PACKS[primaryPack].url,
    sourceFile: files,
  };
}

async function renderAndCalibrate(
  recipe: Recipe,
  curated: CuratedSpec | undefined,
  packsDir: string
) {
  const relative = assetPathFor(recipe.id);
  const mp3Path = path.join(ASSETS, relative);
  const wavPath = path.join(SCRATCH, `${recipe.id}.wav`);
  const raw = await buildRawSamples(recipe, curated, packsDir);
  const spec = SONIC_LAYERS[recipe.layer];

  let targetDb = spec.loudnessDecibels;
  let ceilingDb = SONIC_MASTER.peakCeilingDecibels - MP3_HEADROOM_DB;
  let measured = { durationMs: 0, peakDecibels: -99, loudnessDecibels: -99 };

  for (let pass = 0; pass < 4; pass += 1) {
    const mastered = masterForLayer(raw, recipe.layer, targetDb, ceilingDb);
    await Bun.write(wavPath, toWav(mastered));
    await encodeMp3(wavPath, mp3Path);
    measured = await measureAsset(mp3Path);
    const error = spec.loudnessDecibels - measured.loudnessDecibels;
    const peakExcess = measured.peakDecibels - SONIC_MASTER.peakCeilingDecibels;
    if (Math.abs(error) <= 0.6 && peakExcess <= 0) break;
    targetDb += error;
    if (peakExcess > 0) ceilingDb -= peakExcess + 0.5;
  }

  return {
    id: recipe.id,
    category: recipe.id.split('.')[0] ?? '',
    filename: relative,
    durationMs: measured.durationMs,
    tags: [...recipe.tags],
    volume: 1,
    license: 'CC0-1.0',
    ...provenanceFor(recipe, curated),
    intendedUsage: recipe.usage,
    layer: recipe.layer,
    peakDecibels: measured.peakDecibels,
    loudnessDecibels: measured.loudnessDecibels,
    status: 'active' as const,
  };
}

async function main(): Promise<void> {
  const dirArg = process.argv
    .find((arg) => arg.startsWith('--packs-dir='))
    ?.slice('--packs-dir='.length);
  const packsDir = dirArg ?? process.env['KENNEY_PACKS_DIR'];
  if (!packsDir) {
    throw new Error(
      'Pass --packs-dir=<path> or set KENNEY_PACKS_DIR pointing to verified CC0 Kenney audio packs'
    );
  }

  await mkdir(SCRATCH, { recursive: true });
  const entries = [];
  for (const recipe of SYNTH_RECIPES) {
    entries.push(
      await renderAndCalibrate(recipe, CURATED[recipe.id], packsDir)
    );
  }
  entries.sort((left, right) => (left.id < right.id ? -1 : 1));
  await Bun.write(MANIFEST_PATH, `${JSON.stringify(entries, null, 2)}\n`);
  log.info(`Curated and mastered ${String(entries.length)} sounds.`);
}

await main();
