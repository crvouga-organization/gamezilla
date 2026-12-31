// @io-wall-ok timers
import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n as render } from '@platform/bun-test-solid-client/render';
import { WordTileBoard } from '@product/game-board-ui-client/word-tile-board';
import { WordTileWorkspace } from '@product/game-board-ui-client/word-tile-workbench';
import { cleanup } from '@solidjs/testing-library';

afterEach(cleanup);

type Size = readonly [width: number, height: number];

function resize(element: HTMLElement, [width, height]: Size): void {
  Object.defineProperty(element, 'clientWidth', { value: width });
  Object.defineProperty(element, 'clientHeight', { value: height });
}

async function settledPaint(): Promise<void> {
  await Promise.resolve();
  await new Promise((resolve) => window.requestAnimationFrame(resolve));
  await new Promise((resolve) => window.requestAnimationFrame(resolve));
}

async function gameIn(column: Size, arena: Size, watching = false) {
  const view = render(() => (
    <div data-game-column="" data-testid="column">
      <div data-game-fixed="true">
        <div data-game-board="" data-testid="arena">
          <div data-game-board-content="">
            <WordTileWorkspace
              task="match"
              board={
                <WordTileBoard
                  label="Word board"
                  testId="board"
                  columnLabels={['a']}
                  rowLabels={['1']}
                  cells={[
                    {
                      id: 'a1',
                      letter: '',
                      points: null,
                      square: null,
                      state: 'empty',
                      label: 'a1',
                      enabled: true,
                    },
                  ]}
                  squareText={() => ''}
                  readOnly={watching}
                />
              }
              rack={<div>Letters</div>}
            />
          </div>
        </div>
      </div>
    </div>
  ));
  resize(view.getByTestId('column'), column);
  resize(view.getByTestId('arena'), arena);
  const workspace = view.container.querySelector<HTMLElement>(
    '[data-word-tile-workspace]'
  );
  if (!workspace) throw new Error('Missing word tile workspace');
  workspace.getBoundingClientRect = () => new DOMRect(0, 0, ...arena);
  await settledPaint();
  return {
    layout: workspace.dataset['layout'],
    letters: workspace.dataset['letters'],
    enlarged: view.getByRole('region').dataset['enlarged'],
  };
}

// regression: word-tiles-tiny-board-on-sideways-phones
test('on a phone held sideways the letters stand beside a board that scrolls', async () => {
  for (const [column, arena] of [
    [
      [568, 271],
      [304, 271],
    ],
    [
      [667, 326],
      [403, 326],
    ],
    [
      [800, 311],
      [472, 311],
    ],
  ] as const) {
    expect(await gameIn(column, arena), String(column)).toEqual({
      layout: 'stacked',
      letters: 'beside',
      enlarged: 'true',
    });
    cleanup();
  }
});

test('a watcher sees the whole board beside the note about the racks', async () => {
  expect(await gameIn([667, 326], [403, 326], true)).toEqual({
    layout: 'stacked',
    letters: 'beside',
    enlarged: 'false',
  });
});

// regression: word-tiles-letters-below-the-board-on-wide-phones
test('only a tablet, not a wide phone held sideways, puts the letters under the board', async () => {
  const { layout } = await gameIn([915, 363], [614, 363]);
  expect(layout).toBe('stacked');
  cleanup();
  const tablet = await gameIn([915, 700], [614, 700]);
  expect(tablet.layout).toBe('wide');
});

test('a board with enough room, and a phone held upright, keep their layout', async () => {
  for (const [column, arena] of [
    [
      [844, 341],
      [566, 341],
    ],
    [
      [1280, 700],
      [520, 700],
    ],
    [
      [390, 795],
      [390, 420],
    ],
  ] as const) {
    expect(await gameIn(column, arena), String(column)).toEqual({
      layout: 'stacked',
      letters: undefined,
      enlarged: 'false',
    });
    cleanup();
  }
});
