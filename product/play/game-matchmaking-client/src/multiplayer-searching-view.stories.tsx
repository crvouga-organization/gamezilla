import { games } from '@product/game-ui-client/testing/examples/game-ids';
import { merge } from 'solid-js';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { MatchmakingScreenView } from './matchmaking-screen-view';
import {
  renderStory,
  SPEED_RATINGS,
  STORY_PARAMETERS,
  storyArgs,
} from './matchmaking-screen-view.example';
import { createMultiplayerRefusals } from './multiplayer-refusals';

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
    waitingCrowd: { others: 3, here: 3 },
  },
} satisfies Meta<typeof MatchmakingScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A read-only board carries the search indicator. */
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
    await expect(canvas.queryByTestId('multiplayer-practice')).toBeNull();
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
      turnSeconds: 30,
      seconds: 7,
      rating: '1512',
      range: { radius: 120, maxRadius: 400, widest: false },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const target = await canvas.findByTestId('multiplayer-target');
    await expect(target).toHaveTextContent('30 seconds per turn');
    await expect(canvas.queryByTestId('multiplayer-waiting-clock')).toBeNull();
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
  args: {
    error:
      "Couldn't stop the search. You're still looking for an opponent. Check your connection. Press Back to try again.",
  },
};

/** A failed change leaves the current rated search and the choice to retry. */
export const SwitchRefused: Story = {
  args: { search: { ...meta.args.search, stakes: 'rated' } },
  render: (args) => {
    const row = {
      search_id: 'original',
      standing: 'waiting',
      time_control: meta.args.search.timeControl,
      stakes: 'rated',
      joined_at_ms: 0,
    };
    const feedback = createMultiplayerRefusals(
      {
        gameId: () => games.connectFour,
        game: () => null,
        search: () => row,
        rawSearch: () => row,
      },
      async () => undefined,
      () => true
    );
    const choose = () =>
      feedback.search(
        'begin',
        () => Promise.reject(new Error('Disconnected')),
        row.time_control,
        'casual'
      );
    return renderStory()(
      merge(args, {
        get error() {
          return feedback.error();
        },
        waitingHelp: {
          otherStakes: { stakes: 'casual' as const, searching: 1, choose },
        },
      })
    );
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Try Casual' })
    );
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(await page.findByTestId('multiplayer-other-stakes'));
    await expect(
      await page.findByTestId('multiplayer-error')
    ).toHaveTextContent('still looking for a rated game');
    await expect(
      canvas.getByTestId('multiplayer-stakes-shown')
    ).toHaveTextContent('Rated');
    await expect(
      canvas.getByRole('button', { name: 'Try Casual' })
    ).toBeEnabled();
  },
};

/** Back and Cancel both exit a pending search. */
export const Stop: Story = {
  args: { search: { ...meta.args.search, seconds: 1 } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByTestId('multiplayer-waiting-outlook')
    ).toHaveTextContent('Back stops the search.');
    await expect(canvas.queryByTestId('multiplayer-stop')).toBeNull();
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
    ).toHaveTextContent(
      'Nobody else is looking for this game with your settings.'
    );
  },
};

/** A clock where others wait. */
export const WhileYouWait: Story = {
  args: {
    waitingCrowd: { others: 2, here: 0 },
    waitingHelp: {
      otherClock: {
        name: '10+0',
        searching: 2,
        choose: fn(() => Promise.resolve()),
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const offer = await canvas.findByRole('button', { name: 'Try 10+0' });
    await expect(offer).toHaveAttribute('aria-haspopup', 'dialog');
    await userEvent.click(offer);
    const sheet = within(
      await within(canvasElement.ownerDocument.body).findByRole('dialog')
    );
    await expect(
      await sheet.findByText('Search at 10+0 instead')
    ).toBeVisible();
    await expect(
      sheet.getByText('2 players are looking there now.')
    ).toBeVisible();
    await expect(canvas.getByTestId('multiplayer-waiting')).toBeVisible();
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

/** The other pool has a player at this clock. Opening the offer keeps the current search. */
export const QuietPool: Story = {
  args: {
    search: { ...meta.args.search, stakes: 'casual' },
    waitingCrowd: { others: 0, here: 0 },
    waitingHelp: {
      otherStakes: {
        stakes: 'rated',
        searching: 1,
        choose: fn(() => Promise.resolve()),
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Try Rated' })
    );
    const sheet = within(canvasElement.ownerDocument.body);
    await expect(
      await sheet.findByTestId('multiplayer-other-stakes')
    ).toHaveTextContent('counts toward your rating');
    await expect(
      canvas.getByTestId('multiplayer-stakes-shown')
    ).toHaveTextContent('Casual');
  },
};
