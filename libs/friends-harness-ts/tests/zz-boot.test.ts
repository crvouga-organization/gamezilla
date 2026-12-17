import { test } from 'bun:test';
import { joinViaLink, startSpace } from '@libs/spaces-harness-ts/space-actions';
import { readSpaceLink } from '@libs/spaces-harness-ts/spaces-ui-reads';
import { openHarness } from './open-friends-harness';

test('boot trace', async () => {
  console.log('ZZ == open');
  await using s = await openHarness();
  console.log('ZZ == start');
  await s.apply(startSpace, 'alice');
  await s.advanceTime(2000);
  console.log('ZZ == join');
  const link = await s.read(readSpaceLink, 'alice');
  await s.apply(joinViaLink, 'bob', link!);
  await s.advanceTime(2000);
  console.log('ZZ == idle');
  await s.advanceTime(2000);
}, 120_000);
