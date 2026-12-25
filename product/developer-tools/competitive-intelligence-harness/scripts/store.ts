// @io-wall-ok network timers
import { join } from 'node:path';
import { imagePath } from '@libs/competitive-intelligence-shared-ts/knowledge-publication';
import sharp from 'sharp';
import { differenceHash, sha256Of } from '../src/image-fingerprint';
import { loadCompetitor } from '../src/knowledge-store';
import { writeJson } from '../src/repository-files';
import {
  type FetchedScreenshot,
  parseStoreScreenshots,
  publishStoreScreenshots,
  type StoreScreenshot,
} from '../src/store-screenshots';
import { KNOWLEDGE, pruneImages, storeImage } from './workspace';

const LOOKUP = 'https://itunes.apple.com/lookup';

async function get(url: string): Promise<Response> {
  const response = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (!response.ok)
    throw new Error(`store answered ${String(response.status)}`);
  return response;
}

async function download(
  shot: StoreScreenshot
): Promise<FetchedScreenshot & { readonly bytes: Uint8Array }> {
  const bytes = new Uint8Array(await (await get(shot.url)).arrayBuffer());
  const { width, height } = await sharp(bytes).metadata();
  return {
    ...shot,
    width,
    height,
    sha256: sha256Of(bytes),
    dhash: await differenceHash(bytes),
    bytes,
  };
}

export async function collectStoreScreenshots(
  id: string,
  app: string,
  now: string
): Promise<string[]> {
  const competitor = loadCompetitor(KNOWLEDGE, id);
  const query = new URLSearchParams({ id: app, country: 'us' });
  const body: unknown = await (await get(`${LOOKUP}?${query}`)).json();
  const shots = await Promise.all(
    parseStoreScreenshots(body, id, app).map(download)
  );
  if (shots.length === 0) return [`${id}: the store lists no screenshots`];
  const evidence = publishStoreScreenshots(competitor, app, shots, now);
  for (const shot of shots) storeImage(imagePath(id, shot.sha256), shot.bytes);
  writeJson(join(KNOWLEDGE, 'competitors', `${id}.json`), {
    ...competitor,
    evidence,
  });
  pruneImages(id, evidence);
  return shots.map((shot) => `${shot.id} ${imagePath(id, shot.sha256)}`);
}
