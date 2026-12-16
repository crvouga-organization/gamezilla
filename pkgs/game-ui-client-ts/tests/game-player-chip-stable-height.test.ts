import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const repo = join(import.meta.dir, '../../..');
const read = (path: string) => readFileSync(join(repo, path), 'utf8');

function rule(sheet: string, selector: string): string {
  const start = sheet.search(new RegExp(`^\\s*\\${selector} \\{`, 'm'));
  return start < 0
    ? ''
    : (sheet.slice(start).split('{')[1]?.split('}')[0] ?? '');
}

const SHEET =
  'pkgs/game-ui-client-ts/src/game-player-rail/game-player-rail.module.css';

// regression: player-chip-grows-when-a-badge-appears
test('a player chip leaves room for its name and one line of facts, badge or none', () => {
  const sheet = read(SHEET);
  expect(/\.playerRail \.chipFrame \{([^}]*)\}/.exec(sheet)?.[1]).toContain(
    'min-height: 3.5rem;'
  );
  const badge = /min-height: (var\(--ui-space-[a-z0-9]+\));/.exec(
    rule(read('pkgs/ui-root-client-ts/skin.css'), '.badge')
  )?.[1];
  expect(badge).toBeDefined();
  expect(rule(sheet, '.chipFacts')).toContain(`min-height: ${badge ?? ''};`);
});

// regression: player-chip-grows-when-a-badge-appears
test("a chip's facts keep one line, no sliver of the next", () => {
  const facts = rule(read(SHEET), '.chipFacts');
  expect(facts).toContain('flex-wrap: nowrap;');
  expect(facts).toContain('overflow-x: auto;');
  expect(facts).not.toContain('overflow: hidden;');
});

test('compact tablet and short-phone chipFrame rules reserve avatar border-box height when timed hides avatars', () => {
  const sheet = read(SHEET);
  const compactMatches = sheet.match(
    /min-height:\s*calc\(2rem \+ 2 \* var\(--ui-space-hairline\)\);/g
  );
  expect(compactMatches).toHaveLength(2);
});

test('single-row compact timed chipFrame keeps chipFacts and chipTrailing on row 1', () => {
  const sheet = read(SHEET);
  expect(sheet).toContain('grid-area: 1 / 5 / 2 / 6;');
  expect(sheet).toContain('grid-area: 1 / 6 / 2 / 7;');
});

test('timed compact player chips keep chipName on one line without 2lh expansion', () => {
  expect(read(SHEET)).not.toContain('block-size: 2lh');
});
