import { test } from 'bun:test';
import { APP_SUBS } from '@product/app-shell-shared/app-subs';
import { assertTableBoundaries } from '@product/app-module-shared/boundaries';

test("every sub's queries read only its own tables plus declared readsForeign", async () => {
  await assertTableBoundaries(APP_SUBS);
});
