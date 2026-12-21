import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { removeTree } from '@pkgs/fs-server-ts/remove-tree';
import { REQUIRED_EVENTS } from '@pkgs/sounds-server-ts/catalog';
import { CC0_LICENSE_URL } from '@pkgs/sounds-server-ts/lockfile';
import type { ReconcilerDeps } from '@pkgs/sounds-server-ts/reconciler';
import type {
  SfxMintCandidate,
  SfxMintProvider,
} from '@pkgs/sounds-server-ts/sfxmint';
import {
  SOUND_PRESETS,
  type SoundPresetName,
} from '@pkgs/sounds-shared-ts/sound-presets';

function sha256Bytes(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export async function cleanupTempDirs(tempDirs: string[]): Promise<void> {
  for (const dir of tempDirs.splice(0)) {
    await removeTree(dir);
  }
}

export async function makeTempRoot(tempDirs: string[]): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), 'sounds-reconciler-test-'));
  tempDirs.push(dir);
  await mkdir(path.join(dir, 'licenses'), { recursive: true });
  await mkdir(path.join(dir, 'sources', 'kenney-cc0'), { recursive: true });
  await mkdir(path.join(dir, 'assets'), { recursive: true });
  await mkdir(path.join(dir, 'src'), { recursive: true });
  await writeFile(
    path.join(dir, 'licenses', 'kenney-cc0.json'),
    JSON.stringify({ provider: 'kenney', license: 'CC0-1.0' }),
    'utf8'
  );
  return dir;
}

type FixtureSoundSpec = {
  readonly preset: SoundPresetName;
  readonly description: string;
  readonly variants?: number;
  readonly gainDb?: number;
};

function appendSoundYamlLines(
  lines: string[],
  sounds: Readonly<Record<string, FixtureSoundSpec>>
): void {
  const entries = Object.entries(sounds);
  lines.push(entries.length === 0 ? 'sounds: {}' : 'sounds:');
  for (const [id, entry] of entries) {
    lines.push(
      `  ${id}:`,
      `    preset: ${entry.preset}`,
      `    description: "${entry.description}"`
    );
    if (entry.variants !== undefined) {
      lines.push(`    variants: ${String(entry.variants)}`);
    }
    if (entry.gainDb !== undefined) {
      lines.push(`    gainDb: ${String(entry.gainDb)}`);
    }
  }
}

export function buildCatalogYaml(args: {
  readonly sounds: Readonly<Record<string, FixtureSoundSpec>>;
  readonly eventOverrides?: Readonly<Record<string, string | null>>;
  readonly omitEvent?: string;
  readonly lightOverrides?: Readonly<Record<string, string | null>>;
}): string {
  const lines: string[] = [];
  appendSoundYamlLines(lines, args.sounds);
  lines.push('events:');
  for (const eventId of REQUIRED_EVENTS) {
    if (eventId === args.omitEvent) continue;
    const mapped = args.eventOverrides?.[eventId] ?? null;
    lines.push(`  ${eventId}: ${mapped === null ? 'null' : mapped}`);
  }
  if (args.lightOverrides !== undefined) {
    lines.push('themes:', '  light:');
    for (const [eventId, target] of Object.entries(args.lightOverrides)) {
      lines.push(`    ${eventId}: ${target === null ? 'null' : target}`);
    }
  }
  return `${lines.join('\n')}\n`;
}

export async function seedLocalMasters(
  rootDir: string,
  count: number,
  tag = 'oak'
): Promise<void> {
  const entries: unknown[] = [];
  for (let i = 1; i <= count; i += 1) {
    const rel = `sources/kenney-cc0/${tag}-${String(i)}.wav`;
    const bytes = new TextEncoder().encode(`fake-wav-${tag}-${String(i)}`);
    await writeFile(path.join(rootDir, rel), bytes);
    entries.push({
      provider: 'kenney-cc0',
      providerId: `kenney:${tag}-${String(i)}`,
      sourcePageUrl: 'https://kenney.nl/assets/casino-audio',
      creator: 'Kenney',
      license: 'CC0-1.0',
      licenseUrl: CC0_LICENSE_URL,
      licenseEvidence: 'licenses/kenney-cc0.json',
      sourcePath: rel,
      sourceSha256: sha256Bytes(bytes),
      durationMs: 240,
      tags: [tag, 'wood', 'place', 'tabletop'],
      presets: ['contact', 'feedback', 'control'],
    });
  }
  await writeFile(
    path.join(rootDir, 'sources', 'index.json'),
    JSON.stringify(entries, null, 2),
    'utf8'
  );
}

export function makeFakeProcessor(
  calls: string[]
): NonNullable<ReconcilerDeps['processMaster']> {
  return async ({ inputPath, outputPath, presetName }) => {
    calls.push(`${path.basename(inputPath)}:${presetName}`);
    const input = await readFile(inputPath);
    const out = new TextEncoder().encode(
      `mp3:${presetName}:${sha256Bytes(input)}`
    );
    await mkdir(path.dirname(outputPath), { recursive: true });
    await writeFile(outputPath, out);
    return {
      sha256: sha256Bytes(out),
      measured: {
        durationMs: 240,
        peakDecibels: -6,
        loudnessDecibels: SOUND_PRESETS[presetName].edit.targetLoudnessDb,
        onsetMs: 2,
        tailFloorDecibels: -70,
      },
    };
  };
}

export function makeFakeProvider(args: {
  readonly candidates: readonly {
    readonly slug: string;
    readonly bytes: Uint8Array;
  }[];
  readonly failOnDownloadCall?: number;
  readonly stats: { searches: number; downloads: number };
}): SfxMintProvider {
  const items: readonly SfxMintCandidate[] = args.candidates.map((c, idx) => ({
    slug: c.slug,
    title: c.slug,
    description: c.slug,
    tags: ['wood'],
    fit: 'full',
    score: 0.9 - idx * 0.05,
    durationMs: 250,
    pageUrl: `https://sfxmint.com/sounds/${c.slug}`,
    wavUrl: `https://sfxmint.com/dl/${c.slug}.wav`,
    mp3Url: `https://sfxmint.com/dl/${c.slug}.mp3`,
    wavSha256: sha256Bytes(c.bytes),
    license: 'CC0-1.0',
    licenseUrl: CC0_LICENSE_URL,
  }));
  const bytesMap = new Map(args.candidates.map((c) => [c.slug, c.bytes]));
  return {
    search() {
      return new Promise((resolve) => {
        args.stats.searches += 1;
        resolve({ ok: true, candidates: items, rejectedCount: 0 });
      });
    },
    download(candidate) {
      return new Promise((resolve) => {
        args.stats.downloads += 1;
        if (args.stats.downloads === args.failOnDownloadCall) {
          throw new Error('simulated network drop');
        }
        const bytes = bytesMap.get(candidate.slug);
        if (bytes === undefined) {
          resolve({
            ok: false,
            code: 'PROVIDER_ERROR',
            reason: 'missing fixture',
          });
          return;
        }
        resolve({
          ok: true,
          bytes,
          sha256: sha256Bytes(bytes),
          extension: '.wav',
        });
      });
    },
  };
}
