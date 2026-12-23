import { expect, test } from 'bun:test';
import {
  MAXIMUM_BOARD,
  TWO_CRATES,
} from '@libs/sokoban-client-ts/sokoban-player.example';
import { useSokobanWords } from '@libs/sokoban-client-ts/use-sokoban-words';
import { decodeSokobanBoard } from '@libs/sokoban-shared-ts/sokoban-definition';
import {
  applySokobanMove,
  initialSokobanPosition,
} from '@libs/sokoban-shared-ts/sokoban-position';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { WarehouseRun } from '@pkgs/sokoban-board-client-ts/warehouse';
import { ThemeProvider } from '@pkgs/ui-root-client-ts/theme-context';
import { fireEvent, within } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

function start(definition: string) {
  const decoded = decodeSokobanBoard(definition);
  if (!decoded.valid) throw new Error('Invalid test board');
  const layout = decoded.value;
  const initial = initialSokobanPosition(layout);
  if (!initial.valid) throw new Error('Invalid test position');
  return { layout, initial: initial.value };
}
// regression: sokoban-walk-revisits-static-terrain
test.each([
  {
    width: 320,
    height: 740,
    definition: MAXIMUM_BOARD,
    pushes: 6,
    worker: 'H2',
  },
  { width: 1440, height: 900, definition: TWO_CRATES, pushes: 2, worker: 'D4' },
])('walking at $width px reads terrain only under moving pieces', (fixture) => {
  const { layout, initial } = start(fixture.definition);
  const [position, setPosition] = createSignal(initial);
  let current = initial;
  const reads: number[] = [];
  const board = {
    ...layout,
    squares: new Proxy(layout.squares, {
      get(target, prop, receiver): unknown {
        if (typeof prop === 'string' && /^\d+$/.test(prop))
          reads.push(Number(prop));
        return Reflect.get(target, prop, receiver);
      },
    }),
  };
  const view = renderWithI18n(() => (
    <ThemeProvider fixedLayout={fixture}>
      <WarehouseRun
        active={false}
        words={useSokobanWords()}
        board={board}
        pieces={position()}
        onDirection={(direction) => {
          const next = applySokobanMove(layout, current, direction);
          if (!next.valid) throw new Error('Refused regression move');
          current = next.value;
          setPosition(next.value);
        }}
        onTile={() => undefined}
      />
    </ThemeProvider>
  ));
  const grid = view.getByTestId('sokoban-board');
  const press = (key: string) => {
    fireEvent.keyDown(grid, { key });
    flush();
  };
  if (fixture.width === 320) {
    fireEvent.click(view.getByRole('button', { name: 'Look closer' }));
    flush();
  }
  for (let i = 0; i < fixture.pushes; i++) press('ArrowRight');
  const places = new Set(
    current.crates.map((cell) => cell.y * board.width + cell.x)
  );
  const tile = within(grid).getByRole('img', {
    name: `${fixture.worker}: floor, worker`,
  });
  reads.length = 0;
  for (let i = 0; i < 20; i++) {
    press(i % 2 === 0 ? 'ArrowLeft' : 'ArrowRight');
    expect(tile.getAttribute('aria-label')).toBe(
      `${fixture.worker}: floor${i % 2 === 0 ? '' : ', worker'}`
    );
    const { x, y } = current.worker;
    places.add(y * board.width + x);
  }
  expect(current.moves).toBe(20 + fixture.pushes);
  expect(reads.filter((index) => !places.has(index))).toHaveLength(0);
});
