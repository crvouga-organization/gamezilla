import { afterEach, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderWithI18n as render } from '@platform/bun-test-solid-client/render';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import { cleanup, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { GameActivity } from '../src/game-activity';
import { CurrentGame } from '../src/game-tile/index';

afterEach(cleanup);

const layoutCss = readFileSync(
  join(
    import.meta.dir,
    '..',
    'src',
    'game-session-layout',
    'game-session-layout.module.css'
  ),
  'utf8'
);

// regression: health-4038-game-stage-layout-shifts
test('fixed-stage status rules override plain .yours pill padding so turn changes do not shift horizontally', () => {
  const yoursIndex = layoutCss.indexOf(
    '[data-turn-pill][data-look="plain"] > .yours[data-turn-pill-surface]'
  );
  const stageStatusIndex = layoutCss.indexOf(
    '[data-game-fixed] .band [data-stage-status]'
  );
  expect(yoursIndex).toBeGreaterThan(-1);
  expect(stageStatusIndex).toBeGreaterThan(yoursIndex);
  const block = layoutCss.slice(
    stageStatusIndex,
    layoutCss.indexOf('}', stageStatusIndex) + 1
  );
  expect(block).toContain('& [data-turn-pill] > [data-turn-pill-surface]');
  expect(block).toContain('padding: 0;');
  expect(block).toContain('min-height: 0;');
});

// regression: health-4038-game-stage-layout-shifts
test('compact player-only stages reserve a fixed status row height so multi-line status updates never shift the board', () => {
  const start = layoutCss.indexOf(
    '&:not(:has([data-game-slot="companion"])):has([data-game-players]) {'
  );
  expect(start).toBeGreaterThan(-1);
  const block = layoutCss.slice(start, layoutCss.indexOf('\n    }', start));
  expect(block).toContain('&:has([data-has-status], [data-has-history]) {');
  expect(block).toContain('--status-room: var(--ui-space-10);');
  expect(block).toContain('&:has([data-offer-pending="true"])');
  expect(block).toContain(
    '--status-room: minmax(var(--ui-space-10), max-content);'
  );
  expect(block).toContain('--status-room: var(--ui-space-6);');
  expect(block.replace(/\s+/g, ' ')).toContain(
    'grid-template-rows: 0 minmax(0, auto) var(--status-room) minmax(0, 1fr) var( --controls-room );'
  );
});

// regression: health-4038-game-stage-layout-shifts
test('a spectator keeps the help menu on the result screen without move controls', () => {
  render(() => (
    <ThemeProvider fixedLayout={{ width: 390, height: 757 }}>
      <CurrentGame value={() => 'quoridor'}>
        <GameActivity activity="result" name="Quoridor" facts="Game over">
          <div>Board</div>
        </GameActivity>
      </CurrentGame>
    </ThemeProvider>
  ));
  const help = screen.getByTestId('board-help');
  expect(help.closest('[data-board-menu]')).toBeTruthy();
});

// regression: health-4038-game-stage-layout-shifts
test('match heading keeps board help mounted when the game finishes so heading tools do not shift', () => {
  const [stage, setStage] = createSignal<'playing' | 'finished'>('playing');
  render(() => (
    <ThemeProvider fixedLayout={{ width: 390, height: 757 }}>
      <CurrentGame value={() => 'chess'}>
        <GameActivity
          activity="match"
          stage={stage()}
          name="Chess"
          clock="5+0"
          target={undefined}
          boardMenu={<button type="button" data-testid="moves-slot" />}
        >
          <div>Board</div>
        </GameActivity>
      </CurrentGame>
    </ThemeProvider>
  ));
  expect(screen.getByTestId('board-help')).toBeTruthy();
  expect(screen.getByTestId('moves-slot')).toBeTruthy();
  setStage('finished');
  flush();
  expect(screen.getByTestId('board-help')).toBeTruthy();
  expect(screen.getByTestId('moves-slot')).toBeTruthy();
});

// regression: health-4043-battleship-review-shrinks-the-heading
test.each([
  ['battleship', 'short'],
  ['chess', null],
])(
  'a %s match keeps one heading height from the search to the finished review',
  (game, room) => {
    const [stage, setStage] = createSignal('searching');
    render(() => (
      <ThemeProvider fixedLayout={{ width: 390, height: 757 }}>
        <CurrentGame value={() => game}>
          <GameActivity
            activity="match"
            stage={stage()}
            name="A game"
            clock="5+0"
            target={undefined}
          >
            {undefined}
          </GameActivity>
        </CurrentGame>
      </ThemeProvider>
    ));
    const column = screen
      .getByTestId('multiplayer-screen')
      .querySelector('[data-game-column]');
    for (const next of ['searching', 'setup', 'playing', 'finished']) {
      setStage(next);
      flush();
      expect(column?.getAttribute('data-heading-room')).toBe(room);
    }
  }
);
