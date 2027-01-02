import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const readPkgCss = (relPath: string): string =>
  readFileSync(join(import.meta.dirname, relPath), 'utf8');

test('semantic placeholder CSS only matches skeleton width values, never Avatar data-placeholder="true"', () => {
  const css = readPkgCss(
    '../../../../platform/ui/ui-semantic-client/src/private-layout.css'
  );
  expect(css).not.toMatch(/\[data-placeholder\]/);
  expect(css).toContain('[data-placeholder="short"]');
  expect(css).toContain('[data-placeholder="medium"]');
  expect(css).toContain('[data-placeholder="long"]');
});

test('compact SpaceBar reserves inline room for the session sync indicator so toolbar actions do not shift', () => {
  const css = readPkgCss(
    '../../../spaces/space-ui-client/src/space-shell/space-shell.module.css'
  );
  expect(css).toMatch(
    /\.shell\[data-layout="compact"\]\s+\.sessionStatus\[data-has-session="true"\]\s*\{[^}]*min-inline-size:\s*var\(--ui-space-4\)/s
  );
});

test('SpaceBar reserves the destructive end-action footprint while subscription permissions load', () => {
  const css = readPkgCss(
    '../../../spaces/space-ui-client/src/space-shell/space-shell.module.css'
  );
  expect(css).toMatch(
    /\.endActionReserve\s*\{[^}]*inline-size:\s*calc\(var\(--ui-space-hairline\)\s*\+\s*var\(--ui-control-size-md\)\)/s
  );
  const wideCompactBlock = css.slice(
    css.indexOf('@container space-bar (width >= 22rem)')
  );
  expect(wideCompactBlock).toMatch(
    /&\s+\.endActionReserve\s*\{[^}]*inline-size:\s*calc\(\s*var\(--ui-space-hairline\)\s*\+\s*var\(--tool-gap\)\s*\+\s*var\(--ui-control-size-md\)\s*\)/s
  );
});

test('GameLobbyScreen keeps its compact dock pinned and preserves stable scrollbar gutters', () => {
  const css = readPkgCss(
    '../../../play/game-ui-client/src/game-lobby/game-lobby.module.css'
  );
  expect(css).not.toContain(
    '.screen[data-measure="menu"][data-columns="one"]:has(.mode) > :first-child'
  );
  expect(css).not.toContain('scrollbar-gutter: auto');
});

test('friends and bots lobbies keep the long eyebrow lead and reserve the clock slot', () => {
  const source = readFileSync(
    join(
      import.meta.dirname,
      '../../../play/game-ui-client/src/game-subject.tsx'
    ),
    'utf8'
  );
  expect(source).toContain('<Trans>Play with friends</Trans>');
  expect(source).toContain('<Trans>Play against bots</Trans>');
  expect(source).not.toContain('<Trans>Friends</Trans>');
  expect(source).not.toContain('<Trans>Bots</Trans>');
  expect(source).toContain('data-clock-slot=""');
  const lobby = readPkgCss(
    '../../../play/game-ui-client/src/game-lobby/game-lobby.module.css'
  );
  expect(lobby).toMatch(
    /\.clockSlot\s*\{[^}]*min-inline-size:\s*18ch;[^}]*white-space:\s*nowrap;/s
  );
  expect(lobby).toMatch(
    /\.eyebrow\s*\{[^}]*min-block-size:\s*calc\(2 \* var\(--ui-text-caption-leading\)\);/s
  );
});

test('Quoridor coordinate picker reserves a fixed minimum label track across Move and Wall tools', () => {
  const css = readPkgCss(
    '../../../games/quoridor/quoridor-board-client/src/board.css'
  );
  expect(css).toMatch(
    /\[data-quoridor-coordinates\]\s+\[data-component="Select"\]\s*\{[^}]*grid-template-columns:\s*minmax\(var\(--ui-control-size-md\),\s*auto\)\s+minmax\(0,\s*1fr\);/s
  );
});

test('compact SpaceBar only gives StatusIconSlot a line of its own on screens under 19.5rem', () => {
  const css = readPkgCss(
    '../../../spaces/space-ui-client/src/space-shell/space-shell.module.css'
  );
  const collapseRule =
    /\.shell\[data-layout="compact"\]\s+\.statusPlace:not\(:has\(\[role="status"\]\)\)\s*\{\s*display:\s*none;\s*\}/g;
  const matches = [...css.matchAll(collapseRule)];
  expect(matches).toHaveLength(1);
  const narrowBlock = css.indexOf('@media (width < 19.5rem)');
  expect(narrowBlock).toBeGreaterThan(-1);
  expect(matches[0]?.index ?? -1).toBeGreaterThan(narrowBlock);
});

// regression: phone-header-cuts-space-name
test('the phone bar preserves the connection mark without a competing title', () => {
  const css = readPkgCss(
    '../../../spaces/space-ui-client/src/space-shell/space-shell.module.css'
  );
  const phoneBlock = css.slice(
    css.indexOf('@container space-bar (width < 30rem)')
  );
  expect(phoneBlock).toMatch(
    /^@container[^{]*\{\s*\.shell\[data-layout="compact"\]\s+\.statusPlace\s*\{[^}]*inline-size:\s*0;/
  );
  expect(css).not.toContain('.placeName');
  expect(css).toMatch(/\.spaceBarWhere\s*\{[^}]*clip-path:\s*inset\(50%\)/);
});

test('the phone bar keeps the connection mark in a place the back button cannot move', () => {
  const css = readPkgCss(
    '../../../spaces/space-ui-client/src/space-shell/space-shell.module.css'
  );
  const phoneBlock = css.slice(
    css.indexOf('@container space-bar (width < 30rem)'),
    css.indexOf('@media (width < 19.5rem)')
  );
  expect(phoneBlock).toMatch(
    /\.statusPlace \{[^}]*position: absolute;[^}]*inset-inline-end: 0;/
  );
  expect(phoneBlock).toMatch(
    /\.spaceBarContext \{[^}]*position: relative;[^}]*padding-inline-end: var\(--ui-space-8\);/
  );
  expect(css).toMatch(/\.backButton \{[^}]*min-inline-size: 0;/);
});

test('seat GameClockValue keeps one box across active and inactive turns', () => {
  const css = readPkgCss(
    '../../../play/game-ui-client/src/game-player-rail/game-player-rail.module.css'
  );
  expect(css).toMatch(
    /\.chipTrailing \[data-component="GameClock"\] \{[^}]*& \[data-component="GameClockValue"\] \{[^}]*min-inline-size:\s*3\.5rem;[^}]*min-block-size:\s*calc\(var\(--ui-space-6\) \+ var\(--ui-space-1\)\);/s
  );
});

test('compact PuzzleScreen bounds PuzzleTimeline and PuzzleInfo to independent flex tracks', () => {
  const css = readPkgCss(
    '../../../play/game-ui-client/src/puzzle-screen/puzzle-screen.module.css'
  );
  expect(css).toMatch(
    /& > \[data-component="PuzzleTimeline"\] \{[^}]*flex:\s*1 1 0;[^}]*min-width:\s*0;/s
  );
  expect(css).toMatch(
    /& > \[data-component="PuzzleInfo"\] \{[^}]*flex:\s*1 1 0;[^}]*min-width:\s*0;/s
  );
});

test('phone horizontal GameMoveList takes leading earlier-moves out of flex flow so the move strip never shifts at ply 41', () => {
  const css = readPkgCss(
    '../../../play/game-ui-client/src/game-move-list/game-move-list.module.css'
  );
  const compact = css
    .split('@container stage-strip (height < 7rem) {')[1]
    ?.split('\n}')[0];
  const strip = compact
    ?.split(
      /\[data-game-fixed="true"\]\s+\[data-game-slot="history"\]\s+\.list\[data-layout="table"\]\s*\{/
    )[1]
    ?.split('\n  }')[0];
  expect(strip).toContain('flex-direction: row;');
  expect(strip).toMatch(
    /& > :not\(\.turns,\s*\.heading\)\s*\{[^}]*position:\s*absolute;[^}]*clip-path:\s*inset\(50%\);/s
  );
});

test('BattleshipConfirmationSlot clips its inner content so lock-on countdown never inflates scrollHeight', () => {
  const css = readPkgCss(
    '../../../play/game-board-ui-client/src/battleship-target-layout/battleship-target-layout.module.css'
  );
  expect(css).toMatch(/\.confirmationSlot\s*\{[^}]*overflow:\s*clip;/s);
});

test('a short phone sizes the Battleship heading by the game, never by what its board shows', () => {
  const screen = readPkgCss(
    '../../../play/game-ui-client/src/game-screen/game-screen.module.css'
  );
  expect(screen).toMatch(
    /@container game-column \(width < 550px\) and \(height < 47rem\) \{\s*\[data-heading-room="short"\] \{\s*& > \[data-game-heading\] \{\s*--game-heading-room: var\(--ui-control-size-md\);\s*\}\s*& \[data-game-players\] > \[data-paired\] \{\s*padding-block: 0;/
  );
  const review = readPkgCss(
    '../../../play/game-board-ui-client/src/battleship-target-layout/battleship-navigator.module.css'
  );
  expect(review).toContain('[data-action="analyze-shot"]');
  expect(review).not.toContain('--game-heading-room');
  const withoutReordering = review.replace(
    /& > \[data-game-heading\]:first-child\s*\{\s*order: 1;\s*\}/g,
    ''
  );
  expect(withoutReordering).not.toContain('[data-game-heading]');
  expect(review).not.toMatch(
    /\[data-game-players\](?!\s+\[data-chip-frame\]:not\(\[data-has-trailing\]\)\s*\{)/
  );
});

test('phone puzzle attempt facts line does not depend on dev-only data-component="Text" or "P" attributes', () => {
  const layoutCss = readPkgCss(
    '../../../play/game-ui-client/src/game-session-layout/game-session-layout.module.css'
  );
  expect(layoutCss).not.toContain('[data-component="Text"]');
  const facts =
    layoutCss.split('& > [data-game-facts] {')[1]?.split('\n}')[0] ?? '';
  expect(facts).toContain('flex-wrap: nowrap;');
  expect(layoutCss).toMatch(
    />\s*\[data-game-facts\]\s*>\s*span:global\(\.text\)\s*\{[^}]*min-width: 0;[^}]*white-space: nowrap;[^}]*overflow: hidden;[^}]*text-overflow: ellipsis;/
  );
  const railCss = readPkgCss(
    '../../../play/game-ui-client/src/game-session-layout/side-rail.module.css'
  );
  expect(railCss).not.toContain('[data-component="P"]');
});

// regression: hearts-table-laid-out-twice-per-move
test('on a phone the hearts table stands in a centred block, because a flex column lays its size containers out twice', () => {
  const phone = readPkgCss(
    '../../../games/hearts/hearts-board-client/src/board.css'
  )
    .split('@container arena-room (width < 31.5rem) {')[1]
    ?.split('\n}')[0];
  expect(phone).toMatch(
    /\[data-game-board-content\]:has\(\[data-hearts-table\]\)\s*\{\s*display:\s*block;\s*align-content:\s*safe center;\s*\}/
  );
});
