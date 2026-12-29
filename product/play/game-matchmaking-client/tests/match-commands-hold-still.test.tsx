import { afterEach, expect, test } from 'bun:test';
import { MultiplayerSeat } from '@product/game-matchmaking-client/multiplayer-seat';
import { cleanup, screen, within } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { GAME, mountScreen } from './matchmaking-screen-fixture';
import {
  frameFixture,
  MATCH,
  renderMatchFrame,
  VIEWER,
} from './multiplayer-presentation-fixture';

afterEach(cleanup);

const bar = () => screen.getByRole('group', { name: 'Game actions' });
const commands = () =>
  within(bar())
    .getAllByRole('button')
    .map((button) => button.dataset['testid']);

// regression: resign-slides-away-when-a-draw-is-offered
test('the answers to a draw offer take the room of Draw, before every other command', () => {
  const view = mountScreen({ stage: 'playing' });
  expect(commands()).toEqual([
    'multiplayer-offer-draw-now',
    'multiplayer-open-commands',
    'multiplayer-leave-now',
  ]);
  expect(bar().dataset['answerable']).toBe('true');

  view.set({ game: { ...GAME, draw: 'offered' } });
  expect(commands()[0]).toBe('multiplayer-draw-offered');
  expect(bar().dataset['answerable']).toBe('true');

  view.set({ game: { ...GAME, draw: 'answer' } });
  expect(commands().slice(0, 2)).toEqual([
    'multiplayer-accept-draw',
    'multiplayer-decline-draw',
  ]);
  expect(bar().dataset['answerable']).toBeUndefined();
});

test('a win to claim shares the room with Draw', () => {
  const view = mountScreen({ stage: 'playing' });
  view.set({ game: { ...GAME, opponent: 'claimable' } });
  expect(commands().slice(0, 2)).toEqual([
    'multiplayer-claim-win',
    'multiplayer-offer-draw-now',
  ]);
  expect(bar().dataset['answerable']).toBeUndefined();
});

test('the rating of a finished match is drawn anew beside its change', () => {
  const [change, setChange] = createSignal<number | null>(null);
  const view = renderMatchFrame(frameFixture(), () => (
    <MultiplayerSeat
      game={{
        ...MATCH,
        outcome: 'white',
        white_rating: '1500?',
        white_rating_diff: change(),
      }}
      position={MATCH.fen}
      side="white"
      own
      near
      viewer={VIEWER}
    />
  ));
  const rating = view.getByTestId('multiplayer-seat-white-rating');
  setChange(162);
  flush();
  const settled = view.getByTestId('multiplayer-seat-white-rating');
  expect(settled).not.toBe(rating);
  expect(settled.textContent).toBe('(1500?)');
  expect(settled.nextElementSibling?.textContent).toBe('+162');
});
