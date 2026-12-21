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

test('move review reserves both the position and a full move row', async () => {
  const layout = await sheet('game-session-layout');
  const review = layout.split(':has([data-move-steps]):has(')[1]?.split('}')[0];
  expect(review).toContain('[data-game-information][data-has-status="true"]');
  expect(review).toContain('[data-component="GameMoveList"]');
  expect(review).toContain(
    '--game-information-room: calc(var(--ui-control-size-md) + 2.5rem)'
  );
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

test('compact session targets wrap below the title in space reserved by the rail', async () => {
  const screen = await sheet('../game-screen/game-screen');
  const compact = screen.split(compactRail)[1] ?? '';
  expect(compact).toMatch(/flex-wrap: wrap;[\s\S]*display: contents;/);
  expect(compact).toMatch(/\[data-wrap="true"\]\s*\{\s*flex-basis: 100%;/);
  expect(compact).toMatch(
    /&,\s*& \+ \[data-game-fixed\]\s*\{\s*--game-side-head: 4rem;/
  );
  expect(compact).toContain(':not([data-game-replay], [data-puzzle-attempt])');
});

test('tall puzzle commands only use the compact side rail range', async () => {
  const fixed = await sheet('fixed-stage');
  expect(css).toMatch(compactRail);
  const group = fixed.split(compactRail)[1]?.split('\n}')[0];
  expect(group).toContain('.fixed[data-puzzle-attempt] > .commands');
  expect(group).toContain('.fixed[data-puzzle-attempt] > .companion');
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
