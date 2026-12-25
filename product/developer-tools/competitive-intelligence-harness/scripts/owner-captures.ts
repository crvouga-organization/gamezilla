// @io-wall-ok filesystem
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  adoptCaptures,
  imagePath,
  type OwnerCapture,
} from '@libs/competitive-intelligence-shared-ts/knowledge-publication';
import sharp from 'sharp';
import {
  differenceHash,
  sha256Of,
  toEvidenceImage,
} from '../src/image-fingerprint';
import { loadCompetitor } from '../src/knowledge-store';
import { writeJson } from '../src/repository-files';
import { KNOWLEDGE, storeImage } from './workspace';

async function takeIn(
  id: string,
  folder: string,
  name: string
): Promise<OwnerCapture> {
  const file = join(folder, name);
  const original = readFileSync(file);
  const { width, height } = await sharp(original).metadata();
  const image = await toEvidenceImage(original);
  const sha256 = sha256Of(image);
  const path = imagePath(id, sha256);
  storeImage(path, image);
  return {
    path,
    title: name.replace(/\.[a-z]+$/, ''),
    sha256,
    dhash: await differenceHash(image),
    capturedAt: statSync(file).mtime.toISOString().slice(0, 10),
    viewport: { width, height },
  };
}

export async function adopt(id: string, folder: string): Promise<string> {
  const competitor = loadCompetitor(KNOWLEDGE, id);
  const names = readdirSync(folder)
    .filter((name) => /\.(?:png|jpg|webp)$/.test(name))
    .sort();
  const captures = await Promise.all(
    names.map((name) => takeIn(id, folder, name))
  );
  const evidence = adoptCaptures(competitor, captures);
  writeJson(join(KNOWLEDGE, 'competitors', `${id}.json`), {
    ...competitor,
    evidence,
  });
  return `${id}: ${String(evidence.length - competitor.evidence.length)} adopted`;
}
