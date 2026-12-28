import { expect, test } from 'bun:test';
import { createHarnessIds } from '@platform/uuid-shared/seeded-create-id';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { ACTOR_IDS } from '@product/test-world-harness/parameter-types';
import {
  drawRunTag,
  taggedActorUsername,
  taggedCreateId,
  taggedUsername,
} from '@product/test-world-harness/run-scope';

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

test('a world on its own server mints its seeded ids and names unchanged', () => {
  const plain = createHarnessIds(1).createId;
  const scoped = taggedCreateId(createHarnessIds(1).createId, null);
  expect([scoped(), scoped()]).toEqual([plain(), plain()]);
  expect(taggedUsername('cedar', null)).toBe('cedar');
});

test('two runs on one stack with the same seed mint different ids and names', () => {
  const first = taggedCreateId(createHarnessIds(1).createId, '0a1b2c3d');
  const second = taggedCreateId(createHarnessIds(1).createId, '4e5f6a7b');
  const ids = [first(), first(), second(), second()];
  expect(new Set(ids).size).toBe(4);
  for (const id of ids) expect(id).toMatch(UUID);
  expect(taggedUsername('cedar', '0a1b2c3d')).not.toBe(
    taggedUsername('cedar', '4e5f6a7b')
  );
  expect(taggedUsername('cedar', '0a1b2c3d')).toMatch(/^[a-z0-9_]{3,32}$/);
});

test('a run tag is the eight hex digits a stack run draws', () => {
  expect(() =>
    taggedCreateId(createHarnessIds(1).createId, 'not-a-tag')
  ).toThrow();
});

const REFUSED_TAGS = [
  ['reads as a phone number', '01576941'],
  ['reads as a hate code', '724d1488'],
  ['reads as a swear word', '0bb00b23'],
] as const;

function appAllowsUsername(name: string): boolean {
  return shippedModerationRules().current().checkWrite('username', name)
    .allowed;
}

// regression: run-tag-refused-in-usernames
test.each(REFUSED_TAGS)(
  'a run draws again when its tag %s, so the app lets every actor claim a name',
  (_, refused) => {
    expect(appAllowsUsername(taggedActorUsername('bob', refused))).toBe(false);
    const draws = [refused, '0a1b2c3d'];
    const tag = drawRunTag(() => draws.shift() ?? 'drawn too often');
    expect(tag).toBe('0a1b2c3d');
    for (const actor of Object.values(ACTOR_IDS))
      expect(appAllowsUsername(taggedActorUsername(actor, tag))).toBe(true);
  }
);

test('a run keeps the first tag the app allows in names', () => {
  const draws = ['995ee9d9', '0a1b2c3d'];
  expect(drawRunTag(() => draws.shift() ?? 'drawn too often')).toBe('995ee9d9');
  expect(draws).toEqual(['0a1b2c3d']);
});

test('a run stops when no tag it draws can go into a name', () => {
  let draws = 0;
  const draw = () => {
    draws += 1;
    return '01576941';
  };
  expect(() => drawRunTag(draw)).toThrow('run tag');
  expect(draws).toBeLessThanOrEqual(100);
});

test("an actor's name carries the run's tag on a shared stack; other names do not", () => {
  expect(taggedActorUsername('alice', null)).toBe('alice');
  expect(taggedActorUsername('alice', '0a1b2c3d')).toBe('alice_0a1b2c3d');
  expect(taggedActorUsername('robert_1', '0a1b2c3d')).toBe('robert_1');
  expect(taggedActorUsername('alice_0a1b2c3d', '0a1b2c3d')).toBe(
    'alice_0a1b2c3d'
  );
});
