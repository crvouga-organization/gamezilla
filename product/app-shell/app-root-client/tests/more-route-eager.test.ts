import { expect, test } from 'bun:test';
import { SHELL_ROUTE_TABLE } from '@product/app-root-client/route-table';

test('Settings (/more) is loaded eagerly so opening it never flashes a boot spinner', () => {
  const more = SHELL_ROUTE_TABLE.find((entry) => entry.path === '/more');
  expect(more).toBeDefined();
  expect(more !== undefined && 'preload' in more.component).toBe(false);
});
