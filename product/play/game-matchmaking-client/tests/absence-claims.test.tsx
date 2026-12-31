import { afterEach, expect, test } from 'bun:test';
import type { MatchAbsence } from '@product/game-matchmaking-client/multiplayer-game-view';
import { cleanup, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { GAME, mountScreen } from './matchmaking-screen-fixture';

afterEach(cleanup);

const away = (over: Partial<MatchAbsence> = {}): MatchAbsence => ({
  who: 'opponent',
  brings: 'either',
  name: 'Bob',
  deadline: 0,
  due: true,
  ...over,
});

const playing = (absence: MatchAbsence | null, over = {}) =>
  mountScreen({
    stage: 'playing',
    props: { game: { ...GAME, ...over, absence } },
  });

test('nothing can be claimed while the wait still runs', () => {
  playing(away({ due: false }));
  expect(screen.queryByTestId('multiplayer-claim-win')).toBeNull();
  expect(screen.queryByTestId('multiplayer-claim-draw')).toBeNull();
});

test('after the wait the win is one press away and a draw asks first', () => {
  const view = playing(away());
  const { commands } = view.props();
  screen.getByTestId('multiplayer-claim-draw').click();
  flush();
  expect(commands.offerDraw).not.toHaveBeenCalled();
  expect(commands.ask).toHaveBeenCalledWith('claim-draw');
  screen.getByTestId('multiplayer-claim-win').click();
  flush();
  expect(commands.claimWin).toHaveBeenCalledTimes(1);
});

test('nobody is asked to agree to a draw while they are away', () => {
  playing(away());
  expect(screen.queryByTestId('multiplayer-offer-draw')).toBeNull();
  expect(screen.queryByTestId('multiplayer-offer-draw-now')).toBeNull();
});

test('a side that can no longer win is offered only the draw', () => {
  playing(away({ brings: 'draw' }));
  expect(screen.queryByTestId('multiplayer-claim-win')).toBeNull();
  expect(screen.getByTestId('multiplayer-claim-draw')).toBeEnabled();
});

test.each([
  ['the player who is away', away({ who: 'viewer' })],
  ['a live game the server ends itself', away({ brings: 'forfeit' })],
])('there is nothing to claim for %s', (_, absence) => {
  playing(absence);
  expect(screen.queryByTestId('multiplayer-claim-win')).toBeNull();
  expect(screen.queryByTestId('multiplayer-claim-draw')).toBeNull();
});

test('a draw the absent opponent offered is answered before anything is claimed', () => {
  playing(away(), { draw: 'answer' });
  expect(screen.getByTestId('multiplayer-accept-draw')).toBeEnabled();
  expect(screen.queryByTestId('multiplayer-claim-win')).toBeNull();
});

test('a question about a draw cannot be confirmed once the opponent is back', () => {
  const view = mountScreen({
    stage: 'playing',
    props: { game: { ...GAME, absence: away() }, confirming: 'claim-draw' },
  });
  const confirm = screen.getByTestId('multiplayer-confirm');
  expect(confirm).toBeEnabled();
  expect(screen.getByText('End this game in a draw?')).toBeInTheDocument();
  view.set({ game: { ...GAME, absence: null } });
  expect(confirm).toBeDisabled();
  confirm.click();
  expect(view.props().onConfirm).not.toHaveBeenCalled();
});

test('a player who dropped sees how long they have to return', () => {
  const view = playing(null);
  view.set({
    online: false,
    game: {
      ...GAME,
      absence: away({ who: 'viewer', due: false, deadline: 0 }),
    },
  });
  const offline = screen
    .getByTestId('multiplayer-offline')
    .closest('[data-turn-pill]');
  expect(offline).toHaveTextContent('Offline. Reconnect to continue playing.');
  expect(offline).toHaveTextContent('Bob may claim the win or a draw');
});
