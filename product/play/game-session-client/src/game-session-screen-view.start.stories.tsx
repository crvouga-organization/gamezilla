import { present } from '@platform/assert-shared/present';
import { games } from '@product/game-ui-client/testing/examples/game-ids';
import { GameSetupModeContext } from '@product/spaces-client/game-setup-mode';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { FrameStory } from './game-frame-board.example';
import {
  FRAME_CONTROLS_EXCLUDE,
  frameArgs,
  PEOPLE,
} from './game-frame-story.example';
import { StoryOtherGame } from './game-session-other-game.example';
import { PlayFriendScreenView } from './play-friend-screen-view';
import { waitingPeople } from './waiting-friend';

const meta = {
  id: 'screens-game-sessions-home',
  title: 'Screens/Space/Game sessions/Home',
  component: PlayFriendScreenView,
  tags: ['autodocs'],
  parameters: {
    appRouter: true,
    controls: { exclude: FRAME_CONTROLS_EXCLUDE },
  },
  args: frameArgs(),
  render: (args) => <FrameStory session={args} />,
} satisfies Meta<typeof PlayFriendScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Choose settings before creating a game. Invitations live in People. */
export const NoGame: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByTestId('game-session-create')
    ).toHaveTextContent("I'm ready");
    await expect(canvas.queryByTestId('play-friend-challenge')).toBeNull();
  },
};

const peopleStory = {
  globals: { spaceViewpoint: 'host' },
  parameters: {
    storyRoute: {
      pathname: '/space/story-room',
      tab: false,
      spaceBody: 'shell',
      spaceTitle: 'Connect Four',
    },
  },
};

async function openPeople(canvasElement: HTMLElement) {
  const canvas = within(canvasElement);
  await expect(canvas.queryByTestId('play-friend-challenge')).toBeNull();
  await userEvent.click(await canvas.findByTestId('space-members-button'));
  const members = within(canvasElement.ownerDocument.body);
  const people = await members.findAllByTestId('play-friend-challenge');
  await expect(people).toHaveLength(2);
  return people;
}

/** The space's People sheet includes a game invitation for each opponent. */
export const InviteFromPeople: Story = {
  ...peopleStory,
  play: async ({ canvasElement }) => {
    await openPeople(canvasElement);
  },
};

/** Invite someone with the current game settings. */
export const ChallengePerson: Story = {
  ...peopleStory,
  play: async ({ args, canvasElement }) => {
    const people = await openPeople(canvasElement);
    await userEvent.click(present(people[0], 'first challenge row'));
    await expect(args.onChallenge).toHaveBeenCalledTimes(1);
    await expect(args.onChallenge).toHaveBeenCalledWith(PEOPLE.jordan, {
      local: false,
      minutes: 0,
      increment: 0,
    });
    await expect(args.onChoose).not.toHaveBeenCalled();
  },
};

/** One device starts play immediately. */
export const OneDevice: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await within(canvasElement.ownerDocument.body).findByTestId(
        'friend-device-local'
      )
    );
    await expect(canvas.getByTestId('game-session-create')).toHaveTextContent(
      'Start game'
    );
  },
};

/** No game yet, for a bigger game: the second choice plays against bots. */
export const NoGameManyPlayers: Story = {
  args: { sides: ['white', 'black', 'red', 'blue'] },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('game-session-create')).toBeVisible();
  },
};

const WAITING = waitingPeople({
  host: PEOPLE.avery,
  me: PEOPLE.jordan,
  hostAway: false,
  names: new Map([
    [PEOPLE.avery, 'avery'],
    [PEOPLE.jordan, 'jordan_plays'],
  ]),
});

/** No game yet, and the person may not create one: they see who starts it, their own place and how to play. */
export const WaitingForCreator: Story = {
  args: { canCreate: false, setup: null, waiting: WAITING },
};

/** The host is away while a friend waits. */
export const WaitingForAwayHost: Story = {
  args: {
    canCreate: false,
    setup: null,
    waiting: WAITING.map((each) => ({ ...each, away: each.host })),
  },
};

/** Offline before a game: creating one needs the connection, and says so. */
export const ConnectionNeeded: Story = { args: { connection: 'needed' } };

/** Creating a game was refused: the reason floats over the screen as a toast, with both ways to try again still in place. */
export const ChoiceRefused: Story = {
  args: { error: 'The host is offline.' },
};

/** Someone who may not watch this space's games sees the way forward instead. */
export const Denied: Story = {
  args: {
    denial: {
      subject: 'permission',
      title: 'Join this space to watch its games',
      body: 'Games in a space are for the people in it.',
      action: { label: 'Join space', onPress: fn() },
      dataSet: { testid: 'game-session-denial', reason: 'not_granted' },
    },
  },
};

/**
 * Playing a bot is one press: Start game creates the game with a bot in
 * every other seat, makes its creator ready and starts. Opening the screen
 * creates nothing.
 */
export const PlayBot: Story = {
  render: (args) => <FrameStory session={args} mode="vs-bot" />,
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByTestId('game-session-start'));
    await expect(args.onStartBots).toHaveBeenCalledTimes(1);
    await expect(args.onChoose).not.toHaveBeenCalled();
  },
};

/** Four seats with the other three filled by bots at the selected difficulty. */
export const HeartsBots: Story = {
  args: {
    title: 'Hearts',
    goal: 'Avoid the hearts and the queen of spades. The lowest score wins.',
    ruleReminder: 'Follow suit if you can.',
    sides: ['white', 'black', 'red', 'blue'],
  },
  render: (args) => (
    <FrameStory session={args} mode="vs-bot" gameId={games.hearts} />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByTestId('play-bots-guide')).toHaveAttribute(
      'aria-expanded',
      'false'
    );
    await expect(canvas.getByTestId('play-bots-difficulty')).toHaveTextContent(
      'Medium'
    );
    await expect(canvas.getByTestId('game-session-start')).toBeEnabled();
  },
};

/** Starting against bots was refused: the reason stays, and Start game tries again. */
export const PlayBotRefused: Story = {
  args: { error: 'The host is offline.' },
  render: (args) => <FrameStory session={args} mode="vs-bot" />,
};

/**
 * Quoridor's King of the Hill chosen before the table opens: the host sees
 * the mode they picked beside the one command that opens the table.
 */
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
    ruleReminder: 'Leave every player a path to the hill.',
    sides: ['white', 'black', 'red', 'blue'],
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
      <FrameStory session={args} gameId="quoridor-hill" />
    </GameSetupModeContext>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const fonts = ['Mode', 'Play on', 'Time control'].map((name) => {
      const field = canvas.getByText(name, { selector: '[data-field-name]' });
      const style = getComputedStyle(field);
      return [
        style.fontFamily,
        style.fontSize,
        style.fontWeight,
        style.lineHeight,
      ];
    });
    await expect(fonts[0]).toEqual(fonts[1]);
    await expect(fonts[1]).toEqual(fonts[2]);
    const hill = canvas.getByRole('radio', { name: 'King of the Hill' });
    const classic = canvas.getByRole('radio', { name: 'Classic' });
    const bounds = hill.getBoundingClientRect();
    await expect(bounds.top).toBe(classic.getBoundingClientRect().top);
    await expect(
      bounds.right -
        canvas.getByText('King of the Hill').getBoundingClientRect().right
    ).toBeGreaterThanOrEqual(12);
    await expect(hill.scrollWidth).toBeLessThanOrEqual(hill.clientWidth);
    await expect(canvas.getByTestId('game-session-create')).toBeVisible();
  },
};

/** Playing bots needs the host: someone who may not start a game waits for them. */
export const PlayBotWaitingForHost: Story = {
  args: { canCreate: false },
  render: (args) => <FrameStory session={args} mode="vs-bot" />,
};

/**
 * A bot game is still being set up in the space: Play a Friend says it has
 * to be finished or cancelled before a table for friends opens.
 */
export const BotGameElsewhere: Story = {
  render: (args) => (
    <StoryOtherGame
      opened="Connect Four"
      shown="Connect Four"
      situation={{ kind: 'elsewhere', mode: 'vs-bot' }}
    >
      {(notice) => (
        <FrameStory
          session={args}
          changes={{
            get otherGame() {
              return notice;
            },
          }}
        />
      )}
    </StoryOtherGame>
  ),
};

/**
 * A table for friends is still being set up in the space: Play Bots says it
 * has to be finished or cancelled before a bot game starts.
 */
export const FriendTableElsewhere: Story = {
  render: (args) => (
    <StoryOtherGame
      opened="Connect Four"
      shown="Connect Four"
      situation={{ kind: 'elsewhere', mode: 'vs-human' }}
    >
      {(notice) => (
        <FrameStory
          session={args}
          mode="vs-bot"
          changes={{
            get otherGame() {
              return notice;
            },
          }}
        />
      )}
    </StoryOtherGame>
  ),
};
