import { games } from '@product/game-ui-client/testing/examples/game-ids';
import { GameSetupModeContext } from '@product/spaces-client/game-setup-mode';
import { JORDAN } from '@product/spaces-client/spaces-story.example';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { MatchmakingScreenView } from './matchmaking-screen-view';
import {
  renderStory,
  SPEED_RATINGS,
  STORY_FINISHED_GAME,
  STORY_PARAMETERS,
  storyArgs,
} from './matchmaking-screen-view.example';
import {
  MatchmakingStartExample,
  playerSearch,
  SearchAndStopExample,
} from './matchmaking-start.example';
import { MatchProviders } from './multiplayer-match.example';

const meta = {
  id: 'screens-matchmaking-home',
  title: 'Screens/Space/Matchmaking/Home',
  component: MatchmakingScreenView,
  tags: ['autodocs'],
  parameters: STORY_PARAMETERS,
  render: (args) => renderStory()(args),
  args: {
    ...storyArgs(),
    stage: 'idle',
  },
} satisfies Meta<typeof MatchmakingScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

const TIMED = {
  title: 'Connect Four',
  goal: 'Drop discs in turn. Four of yours in a row wins.',
  find: { players: 2, timed: true, timeControl: '5+0' },
  ratings: SPEED_RATINGS,
} as const;

/** Before a search: find an opponent for a game without clock choices. */
export const FindOpponent: Story = {};

/** A first visit: nothing was ever sought here, so there is no game to return to. */
export const FirstVisit: Story = {
  args: { find: { players: 2, timed: false, timeControl: '5+0', fresh: true } },
};

/** A game with clock choices: show the chosen clock before opening the picker. */
export const FindTimed: Story = {
  args: TIMED,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByTestId('multiplayer-clock-select')
    ).toHaveAttribute('data-value', '5+0');
  },
};

/** Hearts matches four players without a clock. */
export const FindPlayers: Story = {
  render: (args) => renderStory({ gameId: games.hearts })(args),
  args: {
    title: 'Hearts',
    goal: 'No passing. The opening lead rotates each deal. Lowest score wins at 100.',
    find: { players: 4, timed: false, timeControl: '5+0' },
  },
};

/**
 * A game session is under way: seeking is not offered, and returning to the
 * game session is, in its place.
 */
export const ReturnToGameSession: Story = {
  args: {
    returnTo: {
      kind: 'custom',
      spaceId: 'story-table',
      href: '/spaces/story-table',
    },
    onReturn: fn(),
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByTestId('multiplayer-find')).toBeNull();
    await userEvent.click(await canvas.findByTestId('return-to-game-go'));
    await expect(args.onReturn).toHaveBeenCalled();
  },
};

/** An unfinished matched game: who waits, and the way back in place of seeking. */
export const ReturnToMatchedGame: Story = {
  render: (args) => <MatchProviders>{renderStory()(args)}</MatchProviders>,
  args: {
    ...TIMED,
    returnTo: {
      kind: 'matched',
      gameId: games.connectFour,
      href: '/games/connect-four',
      daily: null,
      live: {
        game: 'Connect Four',
        playerId: JORDAN.id,
        myTurn: true,
        timeControl: '5+0',
      },
    },
    onReturn: fn(),
  },
};

/** An unfinished daily game: the last move, and that the opponent is to play. */
export const ReturnToDailyGame: Story = {
  render: (args) => <MatchProviders>{renderStory()(args)}</MatchProviders>,
  args: {
    ...TIMED,
    returnTo: {
      kind: 'matched',
      gameId: games.connectFour,
      href: '/games/connect-four',
      daily: {
        game: 'Connect Four',
        playerId: JORDAN.id,
        myTurn: false,
        lastMove: 'Column 4',
        figures: null,
      },
    },
    onReturn: fn(),
  },
};

/** A command was refused: the reason sits above with the search still on offer. */
export const CommandRefused: Story = {
  args: { error: 'Multiplayer game could not accept that command.' },
};

/**
 * A guest near today's allowance: how many free matched games are left, and
 * the way to unlimited, over the search that is still on offer.
 */
export const GuestFewGamesLeft: Story = {
  args: {
    ...TIMED,
    gamesLeft: { left: 2, action: { label: 'Sign in', onPress: fn() } },
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByTestId('multiplayer-games-left')
    ).toHaveTextContent('2 free games left today');
    await expect(canvas.getByTestId('multiplayer-find')).toBeVisible();
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Sign in' })
    );
    await expect(args.gamesLeft?.action?.onPress).toHaveBeenCalled();
  },
};

/** A guest who used today's allowance is invited to sign in to keep playing. */
export const GuestAllowanceUsed: Story = {
  args: {
    ...TIMED,
    commandDenial: {
      subject: 'quota',
      title: "You've used today's free games",
      body: 'Sign in for 15 daily games and keep your rating, or come back at midnight UTC.',
      action: { label: 'Sign in', onPress: fn() },
      dataSet: {
        testid: 'multiplayer-command-denial',
        reason: 'quota_exhausted',
      },
    },
  },
};

/** J13: the modal's Sign in is the way back to ranked play. */
export const GuestAllowanceSignIn: Story = {
  args: GuestAllowanceUsed.args ?? {},
  play: async ({ args, canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      await body.findByTestId('multiplayer-command-denial-action')
    );
    await expect(args.commandDenial?.action?.onPress).toHaveBeenCalledTimes(1);
  },
};

/** Starting the search failed: a toast says so, with the way to try again, and Find stays on offer. */
export const FindFails: Story = {
  args: {
    ...TIMED,
    onFind: fn(() => Promise.reject(new Error('Connection lost'))),
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByTestId('multiplayer-find'));
    await expect(args.onFind).toHaveBeenCalledWith('5+0');
    const toast = await within(canvasElement.ownerDocument.body).findByTestId(
      'toast'
    );
    await expect(toast).toHaveTextContent("Couldn't start the search.");
    await expect(within(toast).getByTestId('toast-retry')).toBeVisible();
    await expect(canvas.getByTestId('multiplayer-find')).toBeEnabled();
  },
};

/** After a game: the search's hub is one row from the result, for another clock. */
export const AfterTheGame: Story = {
  args: { ...TIMED, stage: 'finished', game: STORY_FINISHED_GAME },
};

/** Offline: a search waits for the connection. */
export const Offline: Story = { args: { online: false } };

/** Long names and many players wrap inside their rows. */
export const LongContent: Story = {
  args: {
    title: 'Connect Four: the extended tournament edition',
    find: { players: 4, timed: true, timeControl: '15+10' },
    ratings: SPEED_RATINGS,
  },
};

/** A first few rated games: the rating wears a “?” and says when it goes. */
export const RatingNotSettled: Story = {
  args: { ratings: [{ pool: 'game', rating: 1534, games: 4 }] },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement.ownerDocument.body);
    await userEvent.click(await canvas.findByTestId('multiplayer-guide'));
    await expect(
      await canvas.findByTestId('multiplayer-rating-game-settles')
    ).toBeVisible();
  },
};

/** Back from a finished game: its record is one press away. */
export const LastGameRecord: Story = {
  args: { ...TIMED, onReview: fn() },
  play: async ({ args, canvasElement }) => {
    await userEvent.click(
      await within(canvasElement).findByTestId('multiplayer-review-last')
    );
    await expect(args.onReview).toHaveBeenCalled();
  },
};

/** What a search does, opened from the setup. */
export const HowItWorks: Story = {
  args: TIMED,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement.ownerDocument.body);
    await userEvent.click(await canvas.findByTestId('multiplayer-guide'));
    await expect(await canvas.findByText('Cancel a search')).toBeVisible();
  },
};

/** What a new player sees first: casual chosen, and what that means. */
export const Casual: Story = {
  args: { ...TIMED, find: { ...TIMED.find, stakes: 'casual' } },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement.ownerDocument.body);
    await expect(
      await canvas.findByTestId('multiplayer-stakes')
    ).toHaveAttribute('data-value', 'casual');
    await userEvent.click(await canvas.findByTestId('multiplayer-guide'));
    await expect(
      canvas.getByTestId('multiplayer-stakes-note')
    ).toHaveTextContent('Your rating stays the same, win or lose.');
    await userEvent.keyboard('{Escape}');
    await userEvent.click(canvas.getByRole('radio', { name: 'Rated' }));
    await expect(args.onChooseStakes).toHaveBeenCalledWith('rated');
    await userEvent.click(await canvas.findByTestId('multiplayer-guide'));
    await expect(
      canvas.getByTestId('multiplayer-stakes-note')
    ).toHaveTextContent(
      'Your rating changes if your opponent also chose Rated.'
    );
  },
};

/** Choosing a time control, then finding an opponent at it. */
export const ChooseTimeControl: Story = {
  args: TIMED,
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      await canvas.findByTestId('multiplayer-clock-select')
    );
    await userEvent.click(
      await canvas.findByTestId('multiplayer-time-control-3-2')
    );
    await expect(args.onChooseTimeControl).toHaveBeenCalledWith('3+2');
    await userEvent.click(await canvas.findByTestId('multiplayer-find'));
    await expect(args.onFind).toHaveBeenCalledWith('3+2');
  },
};

/** The clock picker includes ratings at each speed. */
export const Ratings: Story = {
  args: TIMED,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      await canvas.findByTestId('multiplayer-clock-select')
    );
    await userEvent.click(await canvas.findByTestId('multiplayer-clock-guide'));
    await expect(
      await canvas.findByTestId('multiplayer-rating-blitz-value')
    ).toHaveTextContent('1623');
  },
};

export const KingOfTheHill: Story = {
  parameters: {
    storyRoute: {
      pathname: '/space/story-room',
      tab: false,
      spaceBody: 'shell',
      spaceTitle: 'Quoridor: King of the Hill',
    },
  },
  args: {
    title: 'Quoridor: King of the Hill',
    goal: 'Reach the central hill first. Walls slow the others down.',
    find: {
      players: 4,
      timed: true,
      timeControl: '5+0',
      modeName: 'King of the Hill',
    },
    ratings: SPEED_RATINGS,
  },
  render: (args) => (
    <GameSetupModeContext
      value={{
        gameName: 'Quoridor',
        segments: [
          { key: 'classic', label: 'Classic', emblem: 'duel' },
          { key: 'hill', label: 'King of the Hill', emblem: 'hill' },
        ],
        selected: 'hill',
        onSelect: fn(),
      }}
    >
      {renderStory({ gameId: games.quoridor })(args)}
    </GameSetupModeContext>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole('radio', { name: /King of the Hill/ })
    ).toHaveAttribute('aria-checked', 'true');
  },
};

/** The whole start: Find an opponent, the pairing, then the first move on the board. */
export const FindAndPlay: Story = {
  render: (args) => <MatchmakingStartExample match={args} />,
};

export const ChessIncrement: Story = {
  parameters: {
    storyRoute: {
      pathname: '/space/story-room',
      tab: false,
      spaceBody: 'shell',
      spaceTitle: 'Chess',
    },
  },
  render: (args) => renderStory({ gameId: games.chess })(args),
  args: {
    ...TIMED,
    title: 'Chess',
    goal: 'Checkmate the opposing king.',
    find: { ...TIMED.find, customIncrement: true },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      await canvas.findByTestId('multiplayer-clock-select')
    );
    await userEvent.click(await canvas.findByTestId('multiplayer-more-clocks'));
    await userEvent.click(
      await canvas.findByRole('button', {
        name: 'Increase Seconds added per move',
      })
    );
    await expect(await canvas.findByText('5 min + 1 sec')).toBeVisible();
    await userEvent.click(canvas.getByTestId('multiplayer-time-control-1d'));
    await expect(canvas.queryByTestId('chess-increment')).toBeNull();
    await userEvent.click(canvas.getByTestId('multiplayer-clock-select'));
    await userEvent.click(
      await canvas.findByTestId('multiplayer-time-control-5-0')
    );
  },
};

export const FleetPresets: Story = {
  parameters: {
    storyRoute: {
      pathname: '/space/story-room',
      tab: false,
      spaceBody: 'shell',
      spaceTitle: 'Battleship',
    },
  },
  args: {
    ...TIMED,
    title: 'Battleship',
    goal: 'Sink the opposing fleet.',
    find: {
      ...TIMED.find,
      presets: [
        { id: 'quick/3+2', name: 'Quick 8×8' },
        { id: 'salvo/5+3', name: 'Salvo 10×10' },
        { id: 'russian/10+5', name: 'Russian 10×10' },
        { id: 'armada/15+10', name: 'Armada 12×12' },
      ],
    },
  },
  render: (args) => renderStory({ gameId: games.battleship })(args),
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      await canvas.findByTestId('multiplayer-clock-select')
    );
    const presets = await canvas.findByTestId('multiplayer-presets');
    await userEvent.click(presets);
    const salvo = await canvas.findByTestId('multiplayer-preset-salvo');
    await userEvent.click(salvo);
    await expect(
      canvas.getByTestId('multiplayer-clock-select')
    ).toHaveAttribute('data-value', 'salvo/5+3');
    await userEvent.click(canvas.getByTestId('multiplayer-find'));
    await expect(args.onFind).toHaveBeenCalledWith('salvo/5+3');
  },
};

export const LightCyclesPlayers: Story = {
  render: (args) => playerSearch(games.lightCycles, 'Light Cycles')(args),
  args: {
    title: 'Light Cycles',
    goal: 'Outlast the other riders.',
    find: { players: 2, timed: false, timeControl: '5+0' },
  },
};

function wordTilesSearch(players: 3 | 4): Story {
  return {
    parameters: {
      storyRoute: {
        pathname: '/space/story-room',
        tab: false,
        spaceBody: 'shell',
        spaceTitle:
          players === 3 ? 'Word Tiles for three' : 'Word Tiles for four',
      },
    },
    render: playerSearch(games.wordTiles, 'Word Tiles'),
    args: {
      title: players === 3 ? 'Word Tiles for three' : 'Word Tiles for four',
      goal: 'Build words on the board. The highest score wins.',
      find: { players, timed: true, timeControl: '5+0' },
      ratings: SPEED_RATINGS,
    },
    play: async ({ canvasElement }) => {
      const canvas = within(canvasElement.ownerDocument.body);
      const counts = within(await canvas.findByTestId('game-modes'));
      const chips = counts.getAllByRole('radio');
      await expect(chips.map((chip) => chip.textContent)).toEqual([
        '2',
        '3',
        '4',
      ]);
      if (canvasElement.clientWidth >= 390) {
        const rows = chips.map((chip) => chip.getBoundingClientRect().top);
        await expect(new Set(rows).size).toBe(1);
      }
      await userEvent.click(counts.getByRole('radio', { name: '2' }));
      await expect(canvas.getByTestId('game-modes')).toHaveAttribute(
        'data-value',
        games.wordTiles
      );
      await userEvent.click(
        counts.getByRole('radio', { name: String(players) })
      );
      await userEvent.click(
        await canvas.findByTestId('multiplayer-clock-select')
      );
      const rapid = await canvas.findByTestId('multiplayer-time-control-10-5');
      await userEvent.click(rapid);
      await expect(
        canvas.getByTestId('multiplayer-clock-select')
      ).toHaveAttribute('data-value', '10+5');
    },
  };
}
export const WordTilesThree: Story = { ...wordTilesSearch(3) };
export const WordTilesFour: Story = { ...wordTilesSearch(4) };

/**
 * Every speed's rating has settled: each number stands beside its speed with
 * no "?" and the note that explains the "?" is gone.
 */
export const SettledRatings: Story = {
  args: {
    ...TIMED,
    ratings: SPEED_RATINGS.map((rating, index) => ({
      ...rating,
      rating: 1480 + index * 37,
      games: 14 + index * 9,
    })),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      await canvas.findByTestId('multiplayer-clock-select')
    );
    await userEvent.click(await canvas.findByTestId('multiplayer-clock-guide'));
    await expect(
      await canvas.findByTestId('multiplayer-rating-rapid-games')
    ).toHaveTextContent('32 rated games');
    await expect(canvas.queryByTestId('multiplayer-rating-settles')).toBeNull();
  },
};

/**
 * Nobody has played a rated game yet: every speed starts from the same
 * provisional number, and one line says what the "?" means.
 */
export const NothingRatedYet: Story = {
  args: {
    ...TIMED,
    ratings: SPEED_RATINGS.map((rating) => ({
      ...rating,
      rating: 1500,
      games: 0,
    })),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      await canvas.findByTestId('multiplayer-clock-select')
    );
    await userEvent.click(await canvas.findByTestId('multiplayer-clock-guide'));
    await expect(
      await canvas.findByTestId('multiplayer-rating-settles')
    ).toHaveTextContent(
      'Your rating is an estimate until you’ve played 12 rated games.'
    );
  },
};

/** Stop a pending search and return to the same setup. */
export const SearchAndStop: Story = {
  args: TIMED,
  render: (args) => <SearchAndStopExample match={args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByTestId('multiplayer-find'));
    await userEvent.click(await canvas.findByTestId('multiplayer-stop'));
    await expect(
      await canvas.findByTestId('multiplayer-clock-select')
    ).toHaveAttribute('data-value', '5+0');
  },
};
