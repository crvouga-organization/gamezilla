import { afterEach, expect, test } from 'bun:test';
import { HeartsBoard } from '@product/hearts-client/hearts-board';
import { cleanup, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { renderBoard } from './render';

afterEach(cleanup);

const DEALT = '2C3C4C5C6C7C8C9CTCJCQCKCAC';
const PASSING = 'hearts:1:pass:0,0,0,0:-::-';
const AFTER_ONE_TRICK = 'hearts:1:play:0,0,0,0:0:2C3C4C5C:-';

function table(start: { position: string; hand: string; commitment?: string }) {
  const [over, setOver] = createSignal(false);
  const [position, setPosition] = createSignal(start.position);
  renderBoard(() => (
    <HeartsBoard
      position={position()}
      finalPosition={over() ? start.position : undefined}
      orientation="white"
      interactive={!over() && start.commitment === undefined}
      sound={false}
      syncKey={1}
      setup={null}
      hand={start.hand}
      committed={start.commitment === undefined ? [] : ['white']}
      commitment={start.commitment ?? null}
      testId="hearts"
      onAction={() => undefined}
    />
  ));
  return {
    end: () => {
      setOver(true);
      flush();
    },
    stepBackTo: (earlier: string) => {
      setPosition(earlier);
      flush();
    },
  };
}

const words = () => screen.getByTestId('hearts').textContent ?? '';
const seatsToMove = () =>
  ['white', 'black', 'red', 'blue'].filter(
    (side) =>
      screen.getByTestId(`hearts-seat-${side}`).dataset['active'] === 'true'
  );

// regression: hearts-asks-for-cards-after-resigning
test('a game that ends by a resignation no longer asks for cards to pass', () => {
  const { end } = table({ position: PASSING, hand: DEALT });
  expect(words()).toContain('Passing to');
  expect(words()).toContain('Choosing');
  expect(seatsToMove()).toHaveLength(4);
  end();
  expect(words()).not.toContain('Passing to');
  expect(words()).not.toContain('Choosing');
  expect(words()).toContain('Game ended before the pass.');
  expect(screen.getByTestId('hearts-center')).toHaveAttribute(
    'data-spoken-only',
    'false'
  );
  expect(seatsToMove()).toEqual([]);
  const finalHand = screen.getByRole('toolbar', { name: 'Your final hand' });
  expect(finalHand).toBe(screen.getByTestId('hearts-hand'));
  expect(finalHand.children).toHaveLength(13);
  expect(
    finalHand.querySelectorAll('button[aria-disabled="true"]')
  ).toHaveLength(13);
});

test('a game that ends while cards are being passed waits for nobody', () => {
  const { end } = table({
    position: PASSING,
    hand: DEALT,
    commitment: '2C3C4C',
  });
  expect(words()).toContain('Waiting for every player');
  end();
  expect(words()).not.toContain('Waiting for');
});

test('a game that ends while tricks are played names nobody to play, but shows whose turn it was a step back', () => {
  const { end, stepBackTo } = table({
    position: AFTER_ONE_TRICK,
    hand: '6C7C8C9CTCJCQCKCAC2D3D4D',
  });
  expect(words()).toMatch(/to play|plays next/);
  expect(seatsToMove()).toEqual(['blue']);
  end();
  expect(words()).not.toMatch(/to play|plays next/);
  expect(words()).not.toContain('before the pass');
  expect(seatsToMove()).toEqual([]);
  stepBackTo('hearts:1:play:0,0,0,0:0:2C3C4C:-');
  expect(seatsToMove()).toEqual(['blue']);
});

test('a scored finish keeps the standings and winner without an early-ending message', () => {
  const { end } = table({
    position: 'hearts:9:done:100,20,30,20:-::26,0,0,0',
    hand: '',
  });
  end();
  expect(words()).toContain(
    'Final scores: South 100, West 20, North 30, East 20'
  );
  expect(words()).not.toContain('before the pass');
});
