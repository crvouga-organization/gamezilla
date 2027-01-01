import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { endpointLines } from '@product/game-board-ui-client/path-grid-board';
import { NumberlinkPlayer } from '@product/numberlink-client/numberlink-player';
import { fireEvent } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { playerFixture, renderNumberlink } from './numberlink-client-fixture';

test('an unreadable Numberlink board opens only the selected pack and never plays a move', () => {
  const opened: string[] = [];
  const [pack, setPack] = createSignal('first');
  const choose = (id: string) => (id ? () => opened.push(id) : undefined);
  const view = renderNumberlink(() => (
    <NumberlinkPlayer
      definition="{}"
      state="{}"
      disabled={false}
      onAction={() => opened.push('move')}
      context={{
        kind: 'pack',
        shellOffersWayOn: true,
        onOpenPack: choose(pack()),
      }}
    />
  ));
  const button = () => view.queryByRole('button', { name: 'Pack overview' });
  expect(view.queryByTestId('numberlink-board')).toBeNull();
  expect(view.queryByRole('button', { name: 'More puzzles' })).toBeNull();
  fireEvent.click(view.getByRole('button', { name: 'Pack overview' }));
  setPack('');
  flush();
  expect(button()).toBeNull();
  expect(view.getByTestId('numberlink-unreadable')).toHaveTextContent(
    'Choose another from Pack overview.'
  );
  setPack('second');
  flush();
  fireEvent.click(view.getByRole('button', { name: 'Pack overview' }));
  expect(opened).toEqual(['first', 'second']);
});

const BOARD_CSS = readFileSync(
  join(
    import.meta.dirname,
    '../../../../play/game-board-ui-client/src/path-grid-board/path-grid-board.module.css'
  ),
  'utf8'
);

function declared(selector: string, property: string): string | undefined {
  const start = BOARD_CSS.indexOf(`${selector} {`);
  if (start < 0) return undefined;
  const body = BOARD_CSS.slice(
    BOARD_CSS.indexOf('{', start) + 1,
    BOARD_CSS.indexOf('}', start)
  );
  return body
    .split(';')
    .map((line) => line.trim().split(':'))
    .find(([name]) => name?.trim() === property)?.[1]
    ?.trim();
}

// regression: numberlink-focus-hidden-on-filled-endpoint
test('keyboard focus paints above endpoints with a two-tone edge', () => {
  const focus = Number(declared('.cell:focus-visible::before', 'z-index'));
  const endpoint = Number(declared('.endpoint', 'z-index'));
  expect(focus).toBeGreaterThan(endpoint);
  expect(declared('.cell:focus-visible::before', 'box-shadow')).toContain(
    'inset'
  );
});

// regression: numberlink-long-labels-split-without-hyphen
test('long labels break at a space, or mid-word with a hyphen', () => {
  expect(endpointLines('SUNRISES')).toEqual(['SUNR-', 'ISES']);
  expect(endpointLines('RED STAR')).toEqual(['RED', 'STAR']);
  expect(endpointLines('ABCD')).toEqual(['ABCD']);
  expect(endpointLines('20')).toEqual(['20']);
});

// regression: numberlink-focus-ring-shown-while-pointer-drawing
test('the focus ring belongs to the keyboard, not to pointer drawing', () => {
  const f = playerFixture();
  try {
    f.pointer('pointerdown', 0);
    expect(f.board.getAttribute('data-input')).toBe('pointer');
    f.pointer('pointerup', 0);
    fireEvent.keyDown(f.view.getByTestId('numberlink-board-cell-0'), {
      key: 'ArrowRight',
    });
    expect(f.board.getAttribute('data-input')).toBe('keyboard');
    expect(
      declared(
        '.board[data-input="pointer"] .cell:focus-visible::before',
        'content'
      )
    ).toBe('none');
  } finally {
    f.view.unmount();
  }
});
