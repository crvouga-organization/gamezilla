import { expect, test } from 'bun:test';
import { AWAITING } from '@libs/competitive-intelligence-shared-ts/knowledge-publication';
import { imageOf } from '@libs/competitive-intelligence-shared-ts/markdown-text';
import {
  parseStoreScreenshots,
  publishStoreScreenshots,
} from '../src/store-screenshots';

const SOURCE = 'https://is1-ssl.mzstatic.com/image/thumb/a/b.png';
const body = {
  results: [
    {
      trackId: 7,
      trackName: 'Rival',
      screenshotUrls: [`${SOURCE}/392x696bb.png`],
    },
  ],
};
const fetched = parseStoreScreenshots(body, 'rival', '7').map((shot) => ({
  ...shot,
  sha256: 'c'.repeat(64),
  dhash: '00000000000000aa',
  width: 600,
  height: 1300,
}));

const rival = { id: 'rival', evidence: [] };

test('store screenshots are linked at a readable size and await a description', () => {
  expect(fetched[0]?.url).toBe(`${SOURCE}/600x1300bb.webp`);
  const [entry] = publishStoreScreenshots(rival, '7', fetched, '2026-01-10');
  expect(entry).toMatchObject({
    id: 'rival.store.7.screen-1',
    description: AWAITING,
    method: 'public-document',
    image: {
      path: 'docs/competitive-intelligence/images/rival-cccccccccccccccc.webp',
    },
  });
  if (entry !== undefined)
    expect(imageOf(entry, 'root')).toContain('rival-cccccccccccccccc.webp');
});

test('collecting again keeps what a viewer wrote about the same picture', () => {
  const evidence = publishStoreScreenshots(rival, '7', fetched, '2026-01-10');
  const described = evidence.map((entry) => ({
    ...entry,
    description: 'A board with a clock on each side.',
  }));
  const again = publishStoreScreenshots(
    { id: 'rival', evidence: described },
    '7',
    fetched,
    '2026-02-10'
  );
  expect(again.map((entry) => entry.description)).toEqual([
    'A board with a clock on each side.',
  ]);
});

test('an app the store does not know has no screenshots', () => {
  expect(parseStoreScreenshots({ results: [] }, 'rival', '7')).toEqual([]);
});
