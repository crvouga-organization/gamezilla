import { expect, test } from 'bun:test';
import { startupGrowth, startupModules } from './startup-modules';

test('lists the source files of every startup chunk under lasting names', () => {
  expect(
    startupModules([
      { modules: { 'product/b.ts': 900, 'product/tiny.ts': 20 } },
      { modules: { 'node_modules/.bun/zod@4/node_modules/zod/a.js': 700 } },
      { mappings: '' },
    ])
  ).toEqual({ 'node_modules/zod/a.js': 700, 'product/b.ts': 900 });
});

test('names what grew, largest first, and leaves out what shrank', () => {
  expect(
    startupGrowth(
      { 'a.ts': 1000, 'b.ts': 1000, 'c.ts': 1000 },
      { 'a.ts': 1200, 'b.ts': 900, 'c.ts': 1000, 'd.ts': 5000 }
    )
  ).toEqual(['  +5000 d.ts (new to startup)', '  +200 a.ts']);
});
