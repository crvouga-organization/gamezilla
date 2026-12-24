import { test } from 'bun:test';
import { assertTableBoundaries } from '@product/app-module-shared/boundaries';
import { APP_SUBS } from '@product/app-shell-shared/app-subs';

test("every sub's queries read only its own tables plus declared readsForeign", async () => {
  await assertTableBoundaries(APP_SUBS);
});
