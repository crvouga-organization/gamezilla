import { expect, test } from 'bun:test';
import { prefetchDeferred } from '@platform/async-shared/deferred';
import {
  dictionary,
  SHORT_LEXICON,
} from '@product/word-tiles-shared/word-tiles-dictionary';

test('the short word list comes along with everything else that is fetched ahead', async () => {
  await prefetchDeferred();
  const { loaded } = dictionary.localCache();
  expect(loaded.get(SHORT_LEXICON.key)?.identity).toBe(SHORT_LEXICON);
});
