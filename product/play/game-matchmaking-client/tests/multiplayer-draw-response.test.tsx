import { afterEach, expect, test } from 'bun:test';
import { MultiplayerStatus } from '@product/game-matchmaking-client/multiplayer-status';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import { cleanup, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { GAME, mountScreen } from './matchmaking-screen-fixture';
import {
  frameFixture,
  MATCH,
  renderMatchFrame,
  VIEWER,
} from './multiplayer-presentation-fixture';

afterEach(cleanup);

const answer = { ...GAME, draw: 'answer' } as const;
const PEOPLE = { alice: 'Alice', bob: 'Bob', carol: 'Carol', dan: 'Dan' };
const FOUR_SEAT_MATCH: MultiplayerGame = {
  ...MATCH,
  black_id: 'bob',
  red_id: 'carol',
  blue_id: 'dan',
};

test.each([MATCH, FOUR_SEAT_MATCH])(
  'a draw names the proposer, tracks consent and explains what a move does',
  (match) => {
    const [game, setGame] = createSignal<MultiplayerGame>({
      ...match,
      draw_offer_by: 'bob',
      draw_votes: null,
    });
    const view = renderMatchFrame(
      frameFixture(),
      () => (
        <MultiplayerStatus
          game={game()}
          viewer={VIEWER}
          winnerName=""
          lowOnTime={null}
        />
      ),
      PEOPLE
    );
    const line = () => view.getByTestId('multiplayer-announcement');
    expect(line()).toHaveTextContent('Bob offered you a multiplayer draw.');
    expect(line()).toHaveTextContent(
      match.red_id ? '1/4 agreed' : '1/2 agreed'
    );
    expect(line()).toHaveTextContent('Your move declines.');
    if (match.red_id) {
      const first = line().querySelector(
        '[data-turn-pill-line="title"] > span'
      );
      setGame({ ...game(), draw_votes: JSON.stringify(['bob', 'carol']) });
      flush();
      expect(line()).toHaveTextContent('2/4 agreed');
      expect(first?.isConnected).toBe(false);
      setGame({
        ...game(),
        draw_votes: JSON.stringify(['bob', 'carol', 'alice']),
      });
      flush();
      expect(line()).toHaveTextContent('Bob offered a draw. 3/4 agreed.');
      expect(line()).not.toHaveTextContent('Your move declines.');
    }
    setGame(match);
    flush();
    expect(line()).not.toHaveTextContent('agreed');
    expect(line()).not.toHaveTextContent('offered');
    setGame({ ...match, draw_offer_by: 'alice' });
    flush();
    expect(line()).toHaveTextContent('You offered a draw.');
    expect(line()).not.toHaveTextContent('Your move declines.');
  }
);

test.each([320, 1440])(
  'at %ipx a draw answer keeps board tools and the confirmed exit in Game menu',
  (width) => {
    const view = mountScreen({ stage: 'playing', width });
    const board = screen.getByTestId('slot-board');
    const commands = view.props().commands;
    for (const players of [2, 4]) {
      view.set({
        game: {
          ...answer,
          players,
          drawVotes: { agreed: players / 2, total: players },
        },
      });
      const menu = screen.getByRole('button', { name: 'Game menu' });
      const actions = screen.getByRole('group', { name: 'Game actions' });
      expect(actions).toHaveAttribute('data-offer-pending', 'true');
      expect(
        screen.getByRole('button', { name: 'Accept the multiplayer draw' })
      ).toBeEnabled();
      expect(
        screen.getByRole('button', { name: 'Decline the multiplayer draw' })
      ).toBeEnabled();
      expect(screen.queryByTestId('multiplayer-leave-now')).toBeNull();
      expect(screen.queryByTestId('multiplayer-resign')).toBeNull();
      expect(screen.queryByTestId('multiplayer-flip-board')).toBeNull();
      menu.click();
      flush();
      expect(screen.getByTestId('multiplayer-flip-board')).toBeEnabled();
      screen.getByTestId('multiplayer-resign').click();
      expect(commands.ask).toHaveBeenCalledWith('resign');
      expect(view.props().onConfirm).not.toHaveBeenCalled();
      screen.getByTestId('multiplayer-commands-close').click();
      flush();
      screen.getByTestId('multiplayer-decline-draw').click();
      view.set({ game: GAME });
      expect(screen.queryByTestId('multiplayer-accept-draw')).toBeNull();
      expect(actions).toHaveAttribute('data-offer-pending', 'false');
      expect(
        screen.getByRole('button', { name: 'Resign the multiplayer game' })
      ).toBeEnabled();
      expect(screen.getByTestId('slot-board')).toBe(board);
    }
    expect(commands.declineDraw).toHaveBeenCalledTimes(2);
  }
);
