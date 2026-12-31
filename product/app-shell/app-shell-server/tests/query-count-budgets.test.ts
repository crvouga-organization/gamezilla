import { expect, test } from 'bun:test';
import { bookmarkSamples } from '@platform/sync-engine-shared/bookmark';
import { isResultQuery } from '@platform/sync-engine-shared/queries-types';
import { extractAppWorkload } from '@product/app-shell-server/app-workload';
import { APP_QUERIES } from '@product/app-shell-shared/app-queries';

const MAX_STATEMENTS_ANY_QUERY = 9;

const QUERY_STATEMENT_BUDGETS: Readonly<Record<string, number>> = {
  mySpaces: 1,
  onlineSpaceHosts: 1,
  recommendedSpaces: 1,
  recommendedFriends: 2,
  friendActivity: 2,
  searchPeople: 2,
  userAchievements: 1,
  userActivityFeed: 3,
  userFriendsList: 3,
  userProfileView: 3,
  puzzleContentEditions: 1,
  puzzleContentPlatformPacks: 1,
  puzzleContentPublished: 1,
  puzzleContentPackItems: 1,
  puzzleContentDocumentsById: 1,
  profilesByIds: 1,
  friendships: 1,
  friendRequests: 1,
  userBlocks: 1,
  ownAccountDevices: 1,
  spaceByLink: 1,
};

const SHARED_CACHED_CONTENT_QUERIES = [
  'chessPuzzlePool',
  'chessPuzzleNearest',
  'puzzleContentEditions',
  'puzzleContentPackItems',
  'puzzleContentPlatformPacks',
  'puzzleContentPublished',
] as const;

const PRIVATE_CONTENT_QUERIES = [
  'puzzleContentDocumentsById',
  'puzzleContentDraftCopies',
  'puzzleContentOwned',
] as const;

test('every registered app query stays within its SQL statement-count budget', async () => {
  const manifest = await extractAppWorkload();
  const counts = new Map(
    manifest.queries.map(({ name, statements }) => {
      const waysToAsk = bookmarkSamples(APP_QUERIES[name] ?? {}).length;
      return [name, Math.ceil(statements.length / waysToAsk)];
    })
  );
  for (const [name, ceiling] of Object.entries(QUERY_STATEMENT_BUDGETS)) {
    const actual = counts.get(name);
    expect(actual).toBeDefined();
    expect(actual ?? 0).toBeLessThanOrEqual(ceiling);
  }
  const overGlobalCeiling = [...counts]
    .filter(([, statements]) => statements > MAX_STATEMENTS_ANY_QUERY)
    .map(([name, statements]) => `${name}: ${String(statements)}`);
  expect(overGlobalCeiling).toEqual([]);
});

test('public puzzle content queries share cache topics while private queries stay unshared', () => {
  for (const name of SHARED_CACHED_CONTENT_QUERIES) {
    const def = APP_QUERIES[name];
    expect(def).toBeDefined();
    if (def === undefined || isResultQuery(def)) {
      throw new Error(`expected entity QueryDef for ${name}`);
    }
    expect(def.sharedCacheTopic).toBeDefined();
  }
  for (const name of PRIVATE_CONTENT_QUERIES) {
    const def = APP_QUERIES[name];
    expect(def).toBeDefined();
    if (def === undefined || isResultQuery(def)) {
      throw new Error(`expected entity QueryDef for ${name}`);
    }
    expect(def.sharedCacheTopic).toBeUndefined();
  }
});
