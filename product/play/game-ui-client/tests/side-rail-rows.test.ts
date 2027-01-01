import { expect, test } from 'bun:test';
import { join } from 'node:path';

function sheet(name: string) {
  return Bun.file(
    join(
      import.meta.dir,
      '..',
      'src',
      'game-session-layout',
      name + '.module.css'
    )
  ).text();
}

const css = await sheet('side-rail');
const compactRail =
  /@container game-column \(\(width >= 550px\) and \(height < 440px\)\) or \(\s*\(width >= 880px\) and \(height < 540px\)\s*\) \{/;

// regression: side-rail-seats-cover-status-on-short-desktops
test('a short desktop side rail takes room from the seats, not the status or the actions, and never shrinks its tools row below its buttons', () => {
  expect(css).toMatch(
    /minmax\(var\(--game-information-room, 3rem\),\s*1fr\)\s+minmax\(\s*min-content,\s*auto\s*\)\s+auto;/
  );
  expect(css).toMatch(
    /\[data-game-players\]\s*\{\s*grid-area: 3 \/ 2;[^}]*overflow: auto/
  );
  expect(css).toContain('grid-area: 6 / 2');
});

test('move review reserves the full move row even when the finished board has no turn to announce', async () => {
  const layout = await sheet('game-session-layout');
  const review = layout.split(':has([data-move-steps]):has(')[1]?.split('}')[0];
  expect(review).toContain('[data-game-information][data-has-history="true"]');
  expect(review).not.toContain('[data-has-status');
  expect(review).toContain('[data-component="GameMoveList"]');
  expect(review).toContain(
    '--game-information-room: calc(var(--ui-control-size-md) + 2.5rem)'
  );
  expect(layout).toMatch(
    /\[data-has-status\]\[data-has-history\]\s+\[data-component="GameMoveList"\][^{]*\{\s*--status-room: calc\(var\(--ui-space-10\) \+ var\(--ui-space-6\)\)/
  );
});

test('wide review steps share one full row and size labels against their own space', async () => {
  const bar = await sheet('command-bar');
  const steps = bar.split(
    '[data-move-steps]:not(:has([data-playback-speed]))'
  )[1];
  expect(steps).toContain('container: action-surface / size');
  expect(steps).toContain('grid-column: 1 / -1');
  expect(steps).toContain('flex-wrap: nowrap');
  expect(steps).toContain('flex: 1 1 0');
  expect(css).toMatch(/& \[data-arrow-key-group\] \{\s*grid-column: 1 \/ -1;/);
});

test('a short review shares its move strip with the picker and only hides passive guidance', async () => {
  const companion = await sheet('command-bar');
  const moves = await sheet('../game-move-list/game-move-list');
  const short = '@container game-column (width >= 550px) and (height < 440px)';
  const prompt = companion.split(short)[1]?.split('\n}')[0];
  expect(prompt).toContain('[data-screen="game-session-stage-moves"]');
  expect(prompt).toContain(
    ':has([data-companion-figures], [data-slot="button"]:enabled)'
  );
  expect(prompt).toContain('display: none;');
  const picker = moves.split(short)[1]?.split('\n}')[0];
  expect(picker).toContain('[data-has-status] > &');
  expect(picker).toContain('[data-game-slot="history"]:has(> .list)');
  expect(picker).toContain('flex-direction: row;');
  expect(picker).toContain(
    'max-block-size: calc(2 * var(--ui-control-size-md))'
  );
  expect(picker).toContain('&:has(> button ~ button)');
});

test('portrait review fits both the history strip and current move under the companion', async () => {
  const companion = await sheet('command-bar');
  const review = companion
    .split('@container game-column (width < 880px) and (height >= 440px)')[1]
    ?.split('\n}')[0];
  expect(review).toContain('[data-screen="game-session-stage-moves"]');
  expect(review).toContain('[data-has-status][data-has-history]');
  expect(review).toContain('calc(2 * var(--ui-space-10))');
  expect(review).toMatch(/minmax\(\s*0,\s*1fr\s*\)/);
});

test('short replays reserve a board beside complete seats and keep interactive guidance', async () => {
  const layout = await sheet('game-session-layout');
  const narrow = layout
    .split('(width < 550px) and (height < 440px)')[1]
    ?.split('\n}')[0];
  expect(narrow).toContain('minmax(12.5rem, 60%)');
  expect(narrow).toMatch(/\[data-game-players\]\s*\{\s*grid-area: 2 \/ 2;/);
  expect(narrow).toMatch(/\[data-game-information\]\s*\{\s*grid-area: 3 \/ 2;/);
  const short = layout.split('(width >= 550px) and (height < 440px)')[1];
  expect(short).toContain('&:not(:has([data-slot="button"]:enabled))');
  expect(short).toContain('flex-flow: row nowrap');
});

test('the review disclosure keeps its label beside the move on a short phone', async () => {
  const layout = await sheet('game-session-layout');
  const report = layout
    .split('[data-companion-figures] + [data-slot="button"]')[1]
    ?.split('}')[0];
  expect(report).toContain('flex: none;');
  expect(report).toContain('inline-size: 6rem;');
  expect(report).toContain('min-block-size: var(--ui-control-size-md)');
  expect(css).toMatch(/\[data-companion-figures\]\s*\{\s*display: none;/);
});

test('puzzle and watcher headings draw inside the same space the rail reserves', () => {
  const heading = css.split('--game-side-head: 3.5rem;')[0]?.split('}').at(-1);
  expect(heading).toContain('.railed[data-puzzle-attempt]');
  expect(heading).toContain('[data-component="GameWatcherCount"]');
  expect(heading).toContain(
    ':is(.railed, [data-game-heading], [data-screen-intro])'
  );
  expect(css).toMatch(
    /block-size: var\(--game-side-head, 2\.5rem\);\s*padding-block: 0;/
  );
});

test('the board title and facts each stay on a single line at narrow widths', async () => {
  const screen = await sheet('../game-screen/game-screen');
  expect(screen).toContain('grid-template-rows: auto auto;');
  expect(screen).toMatch(
    /\[data-game-heading-title\],[^}]*white-space: nowrap;[^}]*text-overflow: ellipsis;/
  );
  expect(screen).toMatch(
    /\[data-component="GameFacts"\] \{[^}]*white-space: nowrap;[^}]*text-overflow: ellipsis;/
  );
});

test('a compact study heading keeps Done on the same row as a long title', async () => {
  const screen = await sheet('../game-screen/game-screen');
  const study = screen.split('[data-screen="chess-study"]')[1];
  expect(study).toMatch(
    /^\s*\[data-game-heading-title\]\s*> \[data-screen-intro\]\[data-has-actions="true"\]\s*\{[^}]*flex-wrap: nowrap;[^}]*align-items: center;/
  );
  expect(study).toMatch(/\[data-screen-intro-actions\]\s*\{\s*flex-shrink: 0;/);
});

test('tall puzzle commands only use the compact side rail range', async () => {
  const fixed = await sheet('fixed-stage');
  expect(css).toMatch(compactRail);
  const group = fixed.split(compactRail)[1]?.split('\n}')[0];
  expect(group).toContain('.fixed[data-puzzle-attempt] > .commands');
  expect(group).toContain('.fixed[data-puzzle-attempt] > .companion');
});

test('compact game headings keep help and move history reachable', async () => {
  const fixed = await sheet('fixed-stage');
  const compact = fixed.slice(fixed.lastIndexOf('@container game-column'));
  expect(compact).toContain(':not(:has([data-board-menu]))');
  expect(css).toContain('--game-side-head: var(--ui-control-size-md)');
});

test('a long puzzle prompt and a move strip each have room for their controls', async () => {
  const fixed = await sheet('fixed-stage');
  expect(fixed).toMatch(
    /\.fixed\[data-puzzle-attempt\] > \.companion:has\(\[data-has-heading="true"\]\) \{[^}]*overflow: auto;/
  );
  const layout = await sheet('game-session-layout');
  expect(layout.replace(/\s+/g, '')).toContain(
    '--status-room:calc(var(--ui-control-size-md)+var(--ui-space-hairline))'
  );
});

test('a dialog alert leaves a scrollable result above the bottom safe area', async () => {
  const dialog = await sheet('game-result-dialog');
  const alert = dialog
    .split('[data-toast-host="dialog"]')[1]
    ?.split('\n  }')[0];
  expect(alert).toContain('[data-component="GameResultDialog"]');
  expect(alert).toContain('--ui-safe-area-bottom');
  expect(alert).toContain(
    'max-block-size: calc(100% - var(--result-alert-room))'
  );
  expect(alert).toContain('flex-shrink: 1');
});

test('the stage action bar stays visible when covered by a result modal', async () => {
  const fixed = await sheet('fixed-stage');
  const inert = /\.commands\[inert\]\s*\{([^}]*)\}/.exec(fixed)?.[1] ?? '';
  expect(inert).toContain('pointer-events: none;');
  expect(inert).not.toMatch(/visibility:\s*hidden\b/);
  expect(inert).not.toMatch(/display:\s*none\b/);
  expect(inert).not.toMatch(/opacity:\s*0(?:\.0+)?\s*;/);
});
