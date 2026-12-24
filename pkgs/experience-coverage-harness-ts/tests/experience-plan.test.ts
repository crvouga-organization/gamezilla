import { expect, test } from 'bun:test';
import {
  enumerateStory,
  environments,
  planExperience,
} from '../src/experience-plan';
import type { StoryCatalogEntry } from '../src/scoring';

const stories: StoryCatalogEntry[] = [
  'space-in-game--screen',
  'screens-tasks--large',
  'screens-tasks--new',
].map((id, index) => ({
  id,
  title: 'Screens/Tasks',
  name: 'Example',
  type: 'story',
  importPath: '../../product/play/tasks-client/src/tasks.stories.tsx',
  tags: index === 1 ? ['viewport-desktop'] : [],
}));

test('critical role, game and viewport combinations survive sampling and partitioning', () => {
  const plan = (shard: string) =>
    planExperience(stories, 'sweep', 9, shard).selected;
  const unsharded = plan('1/1');
  const keys = [...plan('1/2'), ...plan('2/2')].map((s) => s.key);
  expect(keys.sort()).toEqual(unsharded.map((s) => s.key).sort());
  expect(
    unsharded.filter(
      (s) => s.storyId === stories[0]?.id && !s.key.includes('@')
    )
  ).toHaveLength(7 * 5 * 2);
  expect(unsharded.some((s) => s.storyId === stories[2]?.id)).toBeTrue();
  expect(
    unsharded.every((s) => s.storyId !== stories[1]?.id || s.width >= 1024)
  ).toBeTrue();
});
test('rotation visits every supported width, height, safe area and theme within one cycle', () => {
  const ids = new Set<string>();
  for (let seed = 0; seed < environments(false).length; seed++) {
    const choice = planExperience(stories, 'sweep', seed, '1/1').selected.find(
      (s) => s.storyId === stories[2]?.id && s.key.includes('@')
    );
    if (!choice) throw Error('Silent omission');
    ids.add(choice.key);
  }
  expect(ids.size).toBe(environments(false).length);
});
test('invalid plans cannot return successful empty shards', () => {
  expect(() => planExperience(stories, 'full', -1, '1/1')).toThrow();
  expect(() => planExperience(stories, 'full', 1, '2/1')).toThrow();
  expect(() => planExperience([], 'full', 0, '1/1')).toThrow();
  expect(() =>
    planExperience([...stories, ...stories], 'full', 0, '1/1')
  ).toThrow();
});

test('the sum of per-story domains agrees with the global coverage denominator', () => {
  const states = stories.flatMap(enumerateStory);
  const keys = new Set(states.map((s) => s.key));
  const plan = planExperience(stories, 'full', 11, '1/1');
  expect(keys.size).toBe(states.length);
  expect(keys.size).toBe(plan.combinations);
  expect(plan.selected.every((s) => keys.has(s.key))).toBeTrue();
  const before = plan.selected
    .filter((s) => s.key.includes('@'))
    .map((s) => s.key)
    .sort();
  const reversed = planExperience([...stories].reverse(), 'full', 11, '1/1');
  expect(
    reversed.selected
      .filter((s) => s.key.includes('@'))
      .map((s) => s.key)
      .sort()
  ).toEqual(before);
});
