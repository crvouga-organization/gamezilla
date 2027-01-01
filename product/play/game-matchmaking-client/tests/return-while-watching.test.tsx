import { afterEach, expect, mock, spyOn, test } from 'bun:test';
import * as feedback from '@platform/sync-engine-client/use-mutation-feedback';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import * as currentUser from '@product/auth-client/use-current-user';
import { ReturnToGameInSpace } from '@product/game-matchmaking-client/return-to-game-offer';
import * as matches from '@product/game-matchmaking-client/use-multiplayer-data';
import * as unfinished from '@product/game-matchmaking-client/use-unfinished-game';
import {
  multiplayerLinkRoute,
  SHARED_MATCHMAKING_SCREEN,
} from '@product/game-matchmaking-shared/multiplayer-link';
import { games } from '@product/game-ui-client/fixtures/game-ids';
import * as room from '@product/spaces-client/space-room-context';
import * as screens from '@product/spaces-client/use-game-screen';
import * as permissions from '@product/spaces-client/use-space-can';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import {
  frameFixture,
  MATCH,
  renderMatchFrame,
} from './multiplayer-presentation-fixture';

afterEach(() => {
  cleanup();
  mock.restore();
});

const waiting = {
  kind: 'matched',
  matchId: 'mine',
  gameId: games.chess,
  href: multiplayerLinkRoute(games.chess),
  daily: null,
  live: { game: 'Chess', playerId: 'bob', myTurn: true, timeControl: '5+0' },
} as const;

const mine = { ...MATCH, id: waiting.matchId };
const theirs = {
  ...MATCH,
  id: 'theirs',
  white_id: 'carol',
  black_id: 'dan',
  turn: 'carol',
};

function stubMatches(host: boolean) {
  const [boards, setBoards] = createSignal([host ? mine : theirs]);
  const [game, setGame] = createSignal<unfinished.UnfinishedGame | null>(
    waiting
  );
  const [refused, setRefused] = createSignal(false);
  spyOn(matches, 'useMultiplayerHost').mockReturnValue(() => host);
  spyOn(matches, 'useMultiplayerSpaceWarming').mockReturnValue({
    boards,
    standalone: () => false,
  });
  spyOn(unfinished, 'useUnfinishedGame').mockReturnValue({
    game,
    isLoading: () => false,
  });
  spyOn(feedback, 'useMutationFeedback').mockReturnValue(() =>
    refused()
      ? {
          status: 'rejected',
          code: 'limit_reached',
          mutationId: 'seek',
          message: null,
          rejectionId: null,
        }
      : null
  );
  return { setBoards, setGame, setRefused };
}

function visit(
  selected: string,
  host = false,
  page = SHARED_MATCHMAKING_SCREEN
) {
  const replace = mock(() => undefined);
  const open = mock(() => undefined);
  const controls = stubMatches(host);
  spyOn(currentUser, 'useMyId').mockReturnValue(() => 'alice');
  spyOn(room, 'useSpaceRoomSessionId').mockReturnValue(() => 'space');
  spyOn(permissions, 'useSpaceCan').mockReturnValue(() => host);
  spyOn(screens, 'useSelectedSpaceGame').mockReturnValue(() => selected);
  spyOn(screens, 'useGameScreen').mockReturnValue({
    screen: () => page,
    show: open,
    showChoices: open,
  });
  spyOn(screens, 'useOpenSpaceGameScreen').mockReturnValue(open);
  renderMatchFrame(
    frameFixture(),
    () => (
      <TaskContext
        scope="content"
        destination={{
          push: open,
          replace,
          back: open,
          canGoBack: () => false,
        }}
      >
        <ReturnToGameInSpace />
      </TaskContext>
    ),
    { bob: 'Bob' }
  );
  flush();
  return { replace, open, ...controls };
}

test.each([games.connectFour, games.chess])(
  'watching a friend play %s offers my own Chess match without moving their space',
  (game) => {
    const { replace, open } = visit(game);
    expect(screen.getByTestId('return-to-game').textContent).toContain(
      'Chess with Bob'
    );
    expect(replace).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('return-to-game-go'));
    expect(replace).toHaveBeenCalledWith(waiting.href);
    expect(open).not.toHaveBeenCalled();
  }
);

test('on my exact match only an unheard refusal offers a return', () => {
  const { setBoards, setRefused } = visit(games.chess);
  expect(screen.queryByTestId('return-to-game')).not.toBeNull();
  setBoards([mine]);
  flush();
  expect(screen.queryByTestId('return-to-game')).toBeNull();
  setRefused(true);
  flush();
  expect(screen.getByTestId('return-to-game').textContent).toContain(
    'Finish your matched game first'
  );
  fireEvent.click(screen.getByTestId('return-to-game-go'));
  flush();
  expect(screen.queryByTestId('return-to-game')).toBeNull();
});

test.each([games.connectFour, games.chess])(
  'the host sees no duplicate return on the %s board or search screen',
  (game) => {
    const { setBoards } = visit(game, true);
    expect(screen.queryByTestId('return-to-game')).toBeNull();
    setBoards([]);
    flush();
    expect(screen.queryByTestId('return-to-game')).toBeNull();
  }
);

test('a game session is offered only outside its own space', () => {
  const { setGame, replace } = visit(games.chess);
  setGame({ kind: 'custom', spaceId: 'space', href: '/space' });
  flush();
  expect(screen.queryByTestId('return-to-game')).toBeNull();
  setGame({ kind: 'custom', spaceId: 'elsewhere', href: '/elsewhere' });
  flush();
  fireEvent.click(screen.getByTestId('return-to-game-go'));
  expect(replace).toHaveBeenCalledWith('/elsewhere');
});

test('the host still returns automatically from the game choices', () => {
  const { open } = visit(games.chess, true, 'choices');
  expect(open).toHaveBeenCalledTimes(1);
  expect(open).toHaveBeenCalledWith(games.chess, SHARED_MATCHMAKING_SCREEN);
});

test.each(['puzzle', 'puzzle-library'])(
  'the host leaves %s for a live match in the same game only on explicit return',
  (page) => {
    const { open } = visit(games.chess, true, page);
    expect(open).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('return-to-game-go'));
    expect(open).toHaveBeenCalledWith(games.chess, SHARED_MATCHMAKING_SCREEN);
  }
);
