import { expect, test } from 'bun:test';
import { SHELL_ROUTE_TABLE } from '@libs/app-root-client-ts/route-table';

test('Settings (/more) is deferred so opening does not download it until navigated', () => {
  const more = SHELL_ROUTE_TABLE.find((entry) => entry.path === '/more');
  expect(more).toBeDefined();
  expect(more !== undefined && 'preload' in more.component).toBe(true);
});
