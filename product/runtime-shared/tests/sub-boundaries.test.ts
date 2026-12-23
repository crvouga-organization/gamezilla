import { test } from 'bun:test';
import { APP_SUBS } from '@product/runtime-shared/app-subs';
import { assertTableBoundaries } from '@product/sub-shared/boundaries';

test("every sub's queries read only its own tables plus declared readsForeign", async () => {
  await assertTableBoundaries(APP_SUBS);
});
