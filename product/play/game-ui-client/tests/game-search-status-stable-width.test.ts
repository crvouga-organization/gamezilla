import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const repo = join(import.meta.dir, '../../../..');
const sheet = readFileSync(
  join(
    repo,
    'product/play/game-ui-client/src/game-search-stage/game-search-stage.module.css'
  ),
  'utf8'
);

function rule(selector: string): string {
  const start = sheet.search(new RegExp(`^\\${selector} \\{`, 'm'));
  return start < 0
    ? ''
    : (sheet.slice(start).split('{')[1]?.split('}')[0] ?? '');
}

test('the search status timer keeps one box from "9 seconds" to "59 seconds"', () => {
  const elapsed = rule('.statusElapsed');
  expect(elapsed).toContain('min-inline-size: 11ch;');
  expect(elapsed).toContain('text-align: end;');
  expect(elapsed).toContain('white-space: nowrap;');
});
