import { expect, test } from 'bun:test';
import { TWO_CRATES } from '@product/sokoban-client/sokoban-player.example';
import { useSokobanWords } from '@product/sokoban-client/use-sokoban-words';
import { decodeSokobanBoard } from '@product/sokoban-shared/sokoban-definition';
import { initialSokobanPosition } from '@product/sokoban-shared/sokoban-position';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { WarehouseRun } from '@platform/sokoban-board-client/warehouse';
import { fireEvent } from '@solidjs/testing-library';

function warehouse() {
  const level = decodeSokobanBoard(TWO_CRATES);
  if (!level.valid) throw new Error('Invalid two-crate level');
  const start = initialSokobanPosition(level.value);
  if (!start.valid) throw new Error('Invalid starting position');
  const moves: (string | number)[] = [];
  const view = renderWithI18n(() => (
    <WarehouseRun
      active={false}
      words={useSokobanWords()}
      board={level.value}
      pieces={start.value}
      onDirection={(direction) => moves.push(direction)}
      onTile={(index) => moves.push(index)}
    />
  ));
  const board = view.getByTestId('sokoban-board');
  board.getBoundingClientRect = () => new DOMRect(0, 0, 350, 300);
  function pointer(type: string, id: number, x: number) {
    const event = new PointerEvent(type, {
      pointerId: id,
      clientX: x,
      clientY: 175,
      button: 0,
      bubbles: true,
    });
    fireEvent(board, event);
  }
  return { board, pointer, moves };
}

test('a second finger owns the rest of the gesture, including a cancelled pinch and the remaining finger release', () => {
  const { pointer, moves } = warehouse();
  pointer('pointerdown', 1, 125);
  pointer('pointermove', 1, 155);
  pointer('pointerdown', 2, 220);
  pointer('pointermove', 2, 285);
  pointer('pointercancel', 2, 285);
  pointer('pointermove', 1, 40);
  pointer('pointerup', 1, 40);
  expect(moves).toEqual([]);
  pointer('pointerdown', 3, 30);
  pointer('pointerup', 3, 90);
  expect(moves).toEqual(['right']);
});

test('a drag back to its origin and a context menu cannot push a crate', () => {
  const { board, pointer, moves } = warehouse();
  pointer('pointerdown', 1, 125);
  pointer('pointermove', 1, 165);
  pointer('pointerup', 1, 125);
  pointer('pointerdown', 2, 125);
  fireEvent.contextMenu(board);
  pointer('pointerup', 2, 125);
  expect(moves).toEqual([]);
  pointer('pointerdown', 3, 125);
  pointer('pointerup', 3, 125);
  expect(moves).toEqual([23]);
});

test('lost capture and interruption abandon pending gameplay', () => {
  const { board, pointer, moves } = warehouse();
  pointer('pointerdown', 3, 90);
  pointer('lostpointercapture', 3, 90);
  pointer('pointerup', 3, 180);
  pointer('pointerdown', 4, 90);
  fireEvent(board.ownerDocument, new Event('visibilitychange'));
  pointer('pointerup', 4, 180);
  expect(moves).toEqual([]);
});

// regression: sokoban-pan-at-fit-submits-step
test('modified arrow keys cannot push the adjacent crate', () => {
  const { board, moves } = warehouse();
  fireEvent.keyDown(board, { key: 'ArrowRight', shiftKey: true });
  expect(moves).toEqual([]);
  fireEvent.keyDown(board, { key: 'ArrowRight' });
  expect(moves).toEqual(['right']);
});

// regression: sokoban-worker-target-under-touch-size
test('a tap that starts on a target acts on it, however far its box reaches past the square', () => {
  const { board, moves } = warehouse();
  const target = board.querySelector<HTMLElement>(
    '[data-target="walk"], [data-target="push"]'
  );
  if (target === null) throw new Error('No square beside the worker');
  const press = { button: 0, pointerId: 1, clientX: 1, clientY: 1 };
  fireEvent.pointerDown(target, press);
  fireEvent.pointerUp(target, press);
  expect(moves).toEqual([Number(target.dataset['square'])]);
});

function swipePointer(
  target: HTMLElement,
  id: number,
  from: { x: number; y: number },
  to: { x: number; y: number }
) {
  for (const [type, point] of [
    ['pointerdown', from],
    ['pointermove', to],
    ['pointerup', to],
  ] as const) {
    fireEvent(
      target,
      new PointerEvent(type, {
        pointerId: id,
        clientX: point.x,
        clientY: point.y,
        button: 0,
        bubbles: true,
      })
    );
  }
}

function stagedWarehouse(options?: {
  infoRect?: DOMRect;
  regionRect?: DOMRect;
  hasStatus?: boolean;
}) {
  const level = decodeSokobanBoard(TWO_CRATES);
  if (!level.valid) throw new Error('Invalid two-crate level');
  const start = initialSokobanPosition(level.value);
  if (!start.valid) throw new Error('Invalid starting position');
  const moves: (string | number)[] = [];
  const view = renderWithI18n(() => (
    <div data-game-board-stage="">
      <div
        data-game-information=""
        data-testid="stage-info"
        data-has-status={options?.hasStatus ? 'true' : undefined}
      />
      <div data-game-board="" data-testid="stage-region">
        <div data-game-board-content="" data-testid="stage-content">
          <WarehouseRun
            active={false}
            words={useSokobanWords()}
            board={level.value}
            pieces={start.value}
            onDirection={(direction) => moves.push(direction)}
            onTile={(index) => moves.push(index)}
          />
        </div>
      </div>
    </div>
  ));
  const board = view.getByTestId('sokoban-board');
  const info = view.getByTestId('stage-info');
  const region = view.getByTestId('stage-region');
  const content = view.getByTestId('stage-content');
  info.getBoundingClientRect = () =>
    options?.infoRect ?? new DOMRect(0, 200, 390, 52);
  region.getBoundingClientRect = () =>
    options?.regionRect ?? new DOMRect(0, 252, 390, 480);
  board.getBoundingClientRect = () => new DOMRect(0, 340, 390, 300);
  return { board, info, region, content, swipe: swipePointer, moves };
}

test('swipes in the white space above and below the board steer it while taps do nothing', () => {
  const { info, content, swipe, moves } = stagedWarehouse();
  swipe(content, 1, { x: 180, y: 700 }, { x: 240, y: 700 });
  swipe(content, 2, { x: 180, y: 290 }, { x: 180, y: 230 });
  swipe(info, 3, { x: 180, y: 220 }, { x: 120, y: 220 });
  expect(moves).toEqual(['right', 'up', 'left']);
  swipe(content, 4, { x: 180, y: 700 }, { x: 180, y: 700 });
  swipe(info, 5, { x: 180, y: 220 }, { x: 180, y: 220 });
  expect(moves).toEqual(['right', 'up', 'left']);
});

test('non-empty stage info and side-rail info do not capture board swipes', () => {
  const withStatus = stagedWarehouse({ hasStatus: true });
  withStatus.swipe(withStatus.info, 1, { x: 180, y: 220 }, { x: 240, y: 220 });
  expect(withStatus.moves).toEqual([]);

  const sideRail = stagedWarehouse({
    regionRect: new DOMRect(0, 0, 600, 700),
    infoRect: new DOMRect(616, 200, 300, 200),
  });
  sideRail.swipe(sideRail.info, 2, { x: 700, y: 250 }, { x: 760, y: 250 });
  expect(sideRail.moves).toEqual([]);
});
