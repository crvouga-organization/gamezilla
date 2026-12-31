import { expect, test } from 'bun:test';
import { spacesToAskAbout } from '@product/spaces-client/use-online-space-ids';
import { ONLINE_SPACE_HOSTS_LIMIT } from '@product/spaces-shared/open-space-sessions-query';

const numbered = (count: number): readonly string[] =>
  Array.from({ length: count }, (_, index) =>
    String(count - index).padStart(4, '0')
  );

// regression: old-spaces-crowded-out-the-live-ones
test('with more spaces than one question may name, the first ones are asked about', () => {
  const newestFirst = numbered(ONLINE_SPACE_HOSTS_LIMIT + 50);
  const asked = spacesToAskAbout(newestFirst);
  expect(asked).toHaveLength(ONLINE_SPACE_HOSTS_LIMIT);
  expect(asked.toReversed()).toEqual(
    newestFirst.slice(0, ONLINE_SPACE_HOSTS_LIMIT)
  );
});

test('the order of the candidates makes no new question', () => {
  expect(spacesToAskAbout(['b', 'a', '', 'b'])).toEqual(
    spacesToAskAbout(['a', 'b'])
  );
});
