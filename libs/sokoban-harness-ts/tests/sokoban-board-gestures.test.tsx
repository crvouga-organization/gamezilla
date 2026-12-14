import { expect, test } from 'bun:test';
import { TWO_CRATES } from '@libs/sokoban-client-ts/sokoban-player.example';
import { useSokobanWords } from '@libs/sokoban-client-ts/use-sokoban-words';
import { decodeSokobanBoard } from '@libs/sokoban-shared-ts/sokoban-definition';
import { initialSokobanPosition } from '@libs/sokoban-shared-ts/sokoban-position';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { WarehouseRun } from '@pkgs/sokoban-board-client-ts/warehouse';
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
