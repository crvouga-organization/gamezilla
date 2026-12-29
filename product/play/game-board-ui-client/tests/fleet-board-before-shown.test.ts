import { afterEach, expect, test } from 'bun:test';
import { createRoot, flush } from 'solid-js';
import { createWholeBoardFit } from '../src/battleship-target-layout/index';

afterEach(() => document.body.replaceChildren());

const room = new DOMRect(0, 0, 390, 400);

function stageNotYetShown() {
  const page = document.implementation.createHTMLDocument('');
  const cell = page.createElement('div');
  cell.style.setProperty('--game-stage-room', '1');
  cell.innerHTML =
    '<div data-game-board-stage><div data-game-board><div data-game-board-content><div></div></div></div></div>';
  const [region, content, board] = [
    '[data-game-board]',
    '[data-game-board-content]',
    '[data-game-board-content] > div',
  ].map((part) => cell.querySelector<HTMLElement>(part));
  if (!region || !content || !board) throw new Error('Missing stage');
  Object.defineProperty(region, 'clientHeight', { value: room.height });
  region.getBoundingClientRect = () => room;
  content.getBoundingClientRect = () => new DOMRect(0, 0, 390, 450);
  board.getBoundingClientRect = () => new DOMRect(0, 0, 390, 390);
  return { cell, board };
}

// regression: fleet-board-unfitted-when-drawn-before-shown
test('a fleet board drawn before its page is shown fits its stage once it is there', async () => {
  const { cell, board } = stageNotYetShown();
  const owned = createRoot((dispose) => ({
    dispose,
    fit: createWholeBoardFit(() => board),
  }));
  try {
    flush();
    expect(owned.fit()).toBeUndefined();
    document.body.append(cell);
    await Promise.resolve();
    await Promise.resolve();
    flush();
    expect(owned.fit()).toBe(340);
  } finally {
    owned.dispose();
  }
});
