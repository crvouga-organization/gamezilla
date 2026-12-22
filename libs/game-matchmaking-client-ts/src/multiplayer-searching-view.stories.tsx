import { ConnectFourStoryBoard } from '@libs/game-session-client-ts/connect-four-story-board.example';
import { games } from '@pkgs/game-ui-client-ts/testing/examples/game-ids';
import { outlastLoadingDelay } from '@pkgs/ui-semantic-client-ts/testing/examples';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { MatchmakingScreenView } from './matchmaking-screen-view';
import {
  renderStory,
  SPEED_RATINGS,
  STORY_PARAMETERS,
  storyArgs,
} from './matchmaking-screen-view.example';

const PRACTICE = { standing: null, start: fn(), stop: fn() } as const;

const meta = {
  id: 'screens-matchmaking-searching',
  title: 'Screens/Space/Matchmaking/Searching',
  component: MatchmakingScreenView,
  tags: ['autodocs'],
  parameters: STORY_PARAMETERS,
  render: (args) => renderStory()(args),
  args: {
    ...storyArgs(),
    stage: 'searching',
    ratings: SPEED_RATINGS,
    search: {
      players: 2,
      gameName: 'Connect Four',
      gameId: games.connectFour,
      goal: storyArgs().goal,
      timeControl: '5+3',
      seconds: 42,
      rating: '1623',
      range: { radius: 400, maxRadius: 400, widest: true },
    },
    searchStats: {
      onlinePlayers: 28,
      searchingInGame: 4,
      activeGames: 9,
      typicalWaitSeconds: 18,
    },
    waitingHelp: { practice: PRACTICE },
    waitingCrowd: { others: 3, here: 3 },
  },
} satisfies Meta<typeof MatchmakingScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Searching: the game board in its loading state on the left and the play-screen sidebar on the right with seats, live stats, and Stop. */
export const Searching: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByRole('heading', { level: 2, name: 'Searching…' })
    ).toBeVisible();
    await expect(
      canvas.getByTestId('multiplayer-waiting-clock')
    ).toHaveTextContent('5 min + 3 sec');
    await expect(
      canvas.getByTestId('multiplayer-stats-online')
    ).toHaveTextContent('28');
    await expect(
      canvas.getByTestId('multiplayer-stats-typical-wait')
    ).toHaveTextContent('~18s');
    await expect(
      canvas.getByTestId('multiplayer-waiting-outlook')
    ).toHaveTextContent(
      'Others are looking too, but nobody close to your rating yet.'
    );
    await expect(
      canvas.getByRole('button', { name: 'Stop searching' })
    ).toBeVisible();
  },
};

/** Searching for three other players of a game with no clock choices. */
export const SearchingForPlayers: Story = {
  render: (args) => renderStory({ gameId: games.hearts })(args),
  args: {
    title: 'Hearts',
    search: {
      goal: 'Take as few hearts as you can. The lowest score wins.',
      players: 4,
      gameName: 'Hearts',
      gameId: games.hearts,
      timeControl: null,
      seconds: 7,
      rating: '1512',
      range: { radius: 120, maxRadius: 400, widest: false },
    },
  },
};

/** A guest follows the host's search without being assigned a seat. */
export const Watching: Story = {
  args: {
    search: { ...meta.args.search, watching: true },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByTestId('multiplayer-watching-search')
    ).toBeVisible();
    await expect(canvas.queryByTestId('multiplayer-stop')).toBeNull();
    await expect(canvas.queryByTestId('multiplayer-search-seat')).toBeNull();
    await expect(canvas.queryByText(/until you stop it/)).toBeNull();
  },
};

/** Offline: the search holds still until the connection returns. */
export const Offline: Story = { args: { online: false } };

/** Stopping was refused: the reason sits above the search, still under way. */
export const StopRefused: Story = {
  args: { error: 'Multiplayer game could not accept that command.' },
};

/** Stopping the search is its one command. */
export const Stop: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByTestId('multiplayer-stop'));
    await expect(args.onStop).toHaveBeenCalled();
  },
};

/** A search just begun: a few seconds in, matching within a narrow rating range that widens. */
export const JustStarted: Story = {
  args: {
    search: {
      players: 2,
      gameName: 'Connect Four',
      gameId: games.connectFour,
      goal: storyArgs().goal,
      timeControl: '5+3',
      seconds: 4,
      rating: '1623',
      range: { radius: 90, maxRadius: 400, widest: false },
    },
  },
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByTestId('multiplayer-waiting-outlook')
    ).toHaveTextContent(
      'The game starts here as soon as an opponent is found.'
    );
  },
};

/** An empty queue says so after half a minute, in the room the line held. */
export const NobodyElse: Story = {
  args: { waitingCrowd: { others: 0, here: 0 } },
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByTestId('multiplayer-waiting-outlook')
    ).toHaveTextContent('Nobody else is looking for this game right now.');
  },
};

/** What fills the wait: practice here, or the clock where others wait. */
export const WhileYouWait: Story = {
  args: {
    waitingCrowd: { others: 2, here: 0 },
    waitingHelp: {
      practice: PRACTICE,
      otherClock: {
        name: '10+0',
        searching: 2,
        choose: fn(() => Promise.resolve()),
      },
    },
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByTestId('multiplayer-while-waiting')
    );
    const sheet = within(
      await within(canvasElement.ownerDocument.body).findByRole('dialog')
    );
    await expect(
      await sheet.findByText('Search at 10+0 instead')
    ).toBeVisible();
    await expect(
      sheet.getByText('2 players are looking there now.')
    ).toBeVisible();
    await expect(args.onStop).not.toHaveBeenCalled();
  },
};

/** A practice game on the search's own board, while the search goes on. */
export const Practicing: Story = {
  args: {
    waitingHelp: { practice: { ...PRACTICE, standing: 'mine' } },
    searchBoard: {
      board: <ConnectFourStoryBoard moves={[3, 3]} interactive />,
      live: true,
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByTestId('multiplayer-waiting-outlook')
    ).toHaveTextContent('Practice game: your turn. Your search goes on.');
    await expect(
      canvas.getByRole('button', { name: 'Stop searching' })
    ).toBeVisible();
  },
};

/** A daily game's search can run for days: the wait counts them. */
export const LongDailySearch: Story = {
  args: {
    search: {
      players: 2,
      gameName: 'Connect Four',
      gameId: games.connectFour,
      goal: storyArgs().goal,
      timeControl: '3d',
      seconds: 2 * 86_400 + 5_400,
      rating: '1551',
      range: { radius: 400, maxRadius: 400, widest: true },
    },
  },
};

/** Stopping is on its way: the command says so and waits. */
export const Stopping: Story = {
  args: { onStop: () => new Promise<void>(() => undefined) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const stop = await canvas.findByTestId('multiplayer-stop');
    await userEvent.click(stop);
    outlastLoadingDelay(canvasElement);
    await waitFor(() => expect(stop).toHaveAttribute('aria-busy', 'true'));
  },
};
