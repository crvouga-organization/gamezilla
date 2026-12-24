import { expect } from 'bun:test';
import { Then } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';
import { stopOffered } from '@product/spaces-harness/space-stopping-ui-reads';

Then('{actor} can stop the space', async (w, actor: Actor) => {
  expect(await w.s.read(stopOffered, actor)).toBe(true);
});

Then('{actor} is not offered to stop the space', async (w, actor: Actor) => {
  expect(await w.s.read(stopOffered, actor)).toBe(false);
});
