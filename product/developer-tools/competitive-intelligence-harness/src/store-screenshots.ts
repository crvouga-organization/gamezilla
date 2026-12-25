import type {
  Competitor,
  Evidence,
} from '@libs/competitive-intelligence-shared-ts/knowledge-model';
import {
  AWAITING,
  imagePath,
} from '@libs/competitive-intelligence-shared-ts/knowledge-publication';
import { byId } from '@libs/competitive-intelligence-shared-ts/ordering';
import * as z from 'zod';

const lookupSchema = z.object({
  results: z.array(
    z.object({
      trackId: z.number(),
      trackName: z.string(),
      screenshotUrls: z.array(z.string()).default([]),
      ipadScreenshotUrls: z.array(z.string()).default([]),
    })
  ),
});

export type StoreScreenshot = {
  readonly id: string;
  readonly title: string;
  readonly url: string;
};

const RENDITION = /\/\d+x\d+bb\.(?:png|jpg|webp)$/;

export function parseStoreScreenshots(
  body: unknown,
  competitor: string,
  app: string
): StoreScreenshot[] {
  const [found] = lookupSchema.parse(body).results;
  if (found === undefined) return [];
  const phone = found.screenshotUrls.length > 0;
  const urls = phone ? found.screenshotUrls : found.ipadScreenshotUrls;
  return urls.map((url, index) => ({
    id: `${competitor}.store.${app}.screen-${String(index + 1)}`,
    title: `${found.trackName.slice(0, 100)}, store screenshot ${String(index + 1)}`,
    url: url.replace(RENDITION, '/600x1300bb.webp'),
  }));
}

export type FetchedScreenshot = StoreScreenshot & {
  readonly sha256: string;
  readonly dhash: string;
  readonly width: number;
  readonly height: number;
};

export function publishStoreScreenshots(
  competitor: Pick<Competitor, 'id' | 'evidence'>,
  app: string,
  shots: readonly FetchedScreenshot[],
  capturedAt: string
): Evidence[] {
  const prefix = `${competitor.id}.store.${app}.screen-`;
  const others = competitor.evidence.filter(
    (entry) => !entry.id.startsWith(prefix)
  );
  const known = new Map(
    competitor.evidence.map((entry) => [entry.image?.dhash, entry])
  );
  const published = shots.map((shot): Evidence => {
    const twin = known.get(shot.dhash);
    const before = twin?.id.startsWith(prefix) === true ? twin : undefined;
    return {
      id: shot.id,
      title: before?.title ?? shot.title,
      description: before?.description ?? AWAITING,
      url: `https://apps.apple.com/us/app/id${app}`,
      capturedAt,
      platform: 'ios',
      viewport: { width: shot.width, height: shot.height },
      auth: 'not-recorded',
      role: 'player',
      screen: before?.screen ?? null,
      game: before?.game ?? null,
      method: 'public-document',
      manifestStep: null,
      landmarks: [],
      image: {
        path: imagePath(competitor.id, shot.sha256),
        sha256: shot.sha256,
        dhash: shot.dhash,
      },
      limitations: [
        'Chosen and edited by the publisher for its store page, so it shows intent and not measured behaviour.',
      ],
    };
  });
  return [...others, ...published].sort(byId);
}
