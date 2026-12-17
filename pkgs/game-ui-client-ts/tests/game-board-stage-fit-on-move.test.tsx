import { expect, test } from 'bun:test';
import { GameBoardStage } from '@pkgs/game-ui-client-ts/game-board-stage';
import { render } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

// regression: board-fit-rebound-on-every-move
test('a move that leaves the board fit as it was measures nothing', async () => {
  const view = document.defaultView;
  if (!view) throw new Error('Missing test window');
  const previous = {
    width: view.innerWidth,
    rect: HTMLElement.prototype.getBoundingClientRect,
  };
  const set = (value: number) =>
    Object.defineProperty(view, 'innerWidth', { configurable: true, value });
  set(1440);
  let measured = 0;
  HTMLElement.prototype.getBoundingClientRect = function () {
    if (this.dataset['component'] === 'GameBoardStage') measured += 1;
    return new DOMRect(0, 0, 560, 700);
  };
  const settled = async () => {
    for (let frame = 0; frame < 8; frame++)
      await new Promise((resolve) => view.requestAnimationFrame(resolve));
  };
  const [moves, setMoves] = createSignal(0);
  const mounted = render(() => (
    <GameBoardStage viewportFit="square" preview={moves() < 0}>
      <span>Board</span>
    </GameBoardStage>
  ));
  try {
    await settled();
    expect(measured).toBeGreaterThan(0);
    measured = 0;
    setMoves(1);
    flush();
    await settled();
    expect(measured).toBe(0);
  } finally {
    mounted.unmount();
    HTMLElement.prototype.getBoundingClientRect = previous.rect;
    set(previous.width);
  }
});
