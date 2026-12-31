import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const repo = join(import.meta.dir, '../../../..');
const read = (path: string) => readFileSync(join(repo, path), 'utf8');

function rule(sheet: string, selector: string): string {
  const start = sheet.search(new RegExp(`^\\s*\\${selector} \\{`, 'm'));
  return start < 0
    ? ''
    : (sheet.slice(start).split('{')[1]?.split('}')[0] ?? '');
}

const SHEET =
  'product/play/game-ui-client/src/game-player-rail/game-player-rail.module.css';

// regression: player-chip-grows-when-a-badge-appears
test('a player chip leaves room for its name and one line of facts, badge or none', () => {
  const sheet = read(SHEET);
  expect(/\.playerRail \.chipFrame \{([^}]*)\}/.exec(sheet)?.[1]).toContain(
    'min-height: 3.5rem;'
  );
  const badge = /min-height: (var\(--ui-space-[a-z0-9]+\));/.exec(
    rule(read('platform/ui/ui-client/skin.css'), '.badge')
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

test('compact seats keep the minimum control height even with small type and no avatar', () => {
  const sheet = read(SHEET);
  const compactMatches = sheet.match(
    /min-height:\s*var\(--ui-control-size-md\);/g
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

test('short landscape rails leave space for the gap between each pair of seats', () => {
  const compact = read(SHEET).split(
    '@container game-column (width >= 550px) and (height < 440px)'
  )[1];
  expect(compact?.split('@container')[0]).toMatch(
    /\.playerRail\[data-seats-4plus="true"\] \{\s*padding-inline: 0;/
  );
});

test('compact multiplayer seats reserve a full name row before profiles arrive', () => {
  const sheet = read(SHEET);
  const arena =
    sheet
      .split(
        '.playerRail[data-seats-3plus="true"] [data-profile-id] .chipFrame,'
      )[1]
      ?.split('@container')[0] ?? '';
  expect(arena).toMatch(/& \.chipFacts \{\s*min-height: var\(--ui-space-xl\);/);
  expect(arena).toMatch(
    /& \.chipNameLine \{\s*min-height: var\(--ui-space-6\);/
  );
  expect(sheet).toMatch(/\.chipName \* \{[^}]*line-height: inherit;/);
  expect(sheet).toMatch(
    /\.chipName \[data-component="Badge"\] \{\s*vertical-align: middle;/
  );
});

test('a changing multiplayer username takes the space left by the rating', () => {
  const sheet = read(SHEET);
  expect(sheet).toMatch(/& > span \{[^}]*display: flex;/);
  expect(sheet).toMatch(/> span:first-child \{[^}]*flex: 1;/);
});

// regression: names-jump-when-a-player-is-away
test('a name glides to make room for a badge and never changes its place in the layout', () => {
  const sheet = read(SHEET);
  const alone =
    /:has\(\.chipFacts\[data-has-facts="true"\]\)\s*\)\s*\.chipNameLine \{([^}]*)\}/.exec(
      sheet
    )?.[1];
  expect(alone).toContain(
    'transform: translateY(calc(var(--ui-space-xl) / 2));'
  );
  expect(alone).not.toContain('grid-');
  expect(rule(sheet, '.chipFacts')).toContain(
    'min-height: var(--ui-space-xl);'
  );
});

test('paired names stay on the first row as seat details arrive', () => {
  const sheet = read(SHEET);
  expect(sheet).toMatch(/& \.chipNameLine \{\s*grid-area: 1 \/ 2 \/ 2 \/ 4;/);
  expect(sheet).not.toMatch(/\.chipNameLine\s*\{[^}]*grid-row:\s*1\s*\/\s*3/);
});
