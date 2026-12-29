import { afterEach, expect, test } from 'bun:test';
import { cleanup, render, screen } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { flush } from 'solid-js';
import { TileRack } from '../src/tile-rack/index';
import { WordTileWorkspace } from '../src/word-tile-workbench/word-tile-workspace';

afterEach(cleanup);

function drawnInATemplate(ui: () => JSX.Element) {
  const template = document.implementation.createHTMLDocument('');
  const container = template.createElement('div');
  template.documentElement.remove();
  render(ui, { container });
  flush();
  return {
    container,
    show: async (): Promise<void> => {
      document.body.append(container);
      await Promise.resolve();
      flush();
    },
  };
}

// regression: word-tiles-crash-when-measured-before-shown
test('a word board drawn before it is on the page takes its room when it is shown', async () => {
  const drawn = drawnInATemplate(() => (
    <div data-game-fixed="true">
      <div data-game-board="" data-testid="region">
        <div data-game-board-content="">
          <WordTileWorkspace
            task="match"
            board={<i />}
            rack={<i />}
            actions={<i />}
            feedback={<i />}
          />
        </div>
      </div>
    </div>
  ));
  const part = (selector: string): HTMLElement => {
    const found = drawn.container.querySelector<HTMLElement>(selector);
    if (found === null) throw new Error(`Missing ${selector}`);
    return found;
  };
  const board = part('[data-word-tile-workspace]');
  Object.defineProperty(part('[data-game-board]'), 'clientHeight', {
    value: 700,
  });
  board.getBoundingClientRect = () => new DOMRect(0, 0, 776, 340);
  expect(board.dataset['layout']).toBe('stacked');
  await drawn.show();
  expect(board.dataset['layout']).toBe('wide');
  expect(board.style.getPropertyValue('--word-tile-room')).toBe('700px');
});

function RackBesideSquare(props: {
  readonly place: (tile: string, square: string) => void;
}): JSX.Element {
  return (
    <>
      <TileRack
        label="Your letters"
        testId="rack"
        tiles={[
          {
            id: 'a1',
            letter: 'A',
            points: 1,
            selected: false,
            placed: false,
            label: 'A, 1 point',
            enabled: true,
          },
        ]}
        placement={{ boardId: 'board', place: props.place }}
        onActivate={() => undefined}
      />
      <div data-drop-board="board">
        <div
          data-testid="square"
          data-cell="112"
          data-state="empty"
          aria-disabled="false"
        />
      </div>
    </>
  );
}

function drag(tile: HTMLElement, onto: HTMLElement): void {
  const original = document.elementFromPoint;
  document.elementFromPoint = () => onto;
  try {
    for (const [type, y] of [
      ['pointerdown', 700],
      ['pointermove', 300],
      ['pointerup', 300],
    ] as const)
      tile.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          button: 0,
          clientX: 40,
          clientY: y,
          isPrimary: true,
          pointerId: 1,
        })
      );
  } finally {
    document.elementFromPoint = original;
  }
}

// regression: letter-tiles-dead-when-drawn-before-shown
test('a letter tile drawn before it is on the page can be dragged onto the board', async () => {
  const placed: string[] = [];
  const drawn = drawnInATemplate(() => (
    <RackBesideSquare
      place={(tile, square) => placed.push(`${tile} on ${square}`)}
    />
  ));
  await drawn.show();
  drag(screen.getByTestId('rack-a1'), screen.getByTestId('square'));
  expect(placed).toEqual(['a1 on 112']);
});
