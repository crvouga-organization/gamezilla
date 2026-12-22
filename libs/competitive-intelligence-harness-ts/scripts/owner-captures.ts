// @io-wall-ok filesystem process
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  adoptCaptures,
  type OwnerCapture,
} from '@libs/competitive-intelligence-shared-ts/knowledge-publication';
import sharp from 'sharp';
import { differenceHash, sha256Of } from '../src/image-fingerprint';
import { loadCompetitor } from '../src/knowledge-store';
import { writeJson } from '../src/repository-files';
import { KNOWLEDGE, REPO } from './workspace';

const FOLDER = 'docs/ui-inspo';

function firstCommitted(path: string): string {
  const log = Bun.spawnSync(
    ['git', 'log', '--follow', '--format=%as', '--', path],
    { cwd: REPO }
  );
  const days = log.stdout.toString().trim().split('\n');
  return days.at(-1) ?? '';
}

async function describeFile(
  name: string,
  prefix: string
): Promise<OwnerCapture> {
  const path = `${FOLDER}/${name}`;
  const bytes = readFileSync(join(REPO, path));
  const still = name.endsWith('.png');
  const meta = still ? await sharp(bytes).metadata() : null;
  return {
    path,
    title: name.replace(/\.[a-z]+$/, '').slice(prefix.length + 1),
    sha256: sha256Of(bytes),
    dhash: still ? await differenceHash(bytes) : null,
    capturedAt: firstCommitted(path),
    viewport: meta === null ? null : { width: meta.width, height: meta.height },
  };
}

export async function adopt(id: string, prefix: string): Promise<string> {
  const competitor = loadCompetitor(KNOWLEDGE, id);
  const names = readdirSync(join(REPO, FOLDER))
    .filter((name) => name.startsWith(`${prefix}-`))
    .sort();
  const captures = await Promise.all(
    names.map((name) => describeFile(name, prefix))
  );
  const evidence = adoptCaptures(competitor, captures);
  writeJson(join(KNOWLEDGE, 'competitors', `${id}.json`), {
    ...competitor,
    evidence,
  });
  return `${id}: ${String(evidence.length - competitor.evidence.length)} adopted`;
}
