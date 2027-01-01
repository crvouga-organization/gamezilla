import { games } from '@product/game-ui-client/testing/examples/game-ids';
import { createSignal } from 'solid-js';
import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { FrameStory } from './game-frame-board.example';
import { FRAME_NO_PLAY } from './game-frame-empty';
import {
  BOT_CHOICES,
  FRAME_BOT_CONFIGURING as BOT_CONFIGURING,
  BOT_SEAT,
  FRAME_CONFIGURING as CONFIGURING,
  FRAME_FOUR_SEATS,
  FRAME_GUEST,
  FRAME_TIMED,
  FRAME_TIMED_GUEST,
  FRAME_WITH_OPTIONS,
  HOST_CHOICES,
  HOST_CLOCK_ONLY,
  HOST_SEAT,
  INVITED_SEAT,
  OPEN_SEAT,
} from './game-frame-setup-story.example';
import {
  AVERY,
  AVERY_LONG,
  FRAME_CONTROLS_EXCLUDE,
  frameArgs,
  JORDAN,
  JORDAN_LONG,
  LONG_NAMED_PEOPLE,
  PEOPLE,
  person,
  seat,
  setup,
  setupSeat,
  status,
} from './game-frame-story.example';
import type { FrameSetupSeat } from './game-frame-view-types';
import { StoryOtherGame } from './game-session-other-game.example';
import {
  BotDifficultyExample,
  FriendsNavigationExample,
  GameSessionStartExample,
} from './game-session-start.example';
import { PlayFriendScreenView } from './session-screen-view';

const meta = {
  id: 'screens-game-sessions-setup',
  title: 'Screens/Space/Game sessions/Setup',
  component: PlayFriendScreenView,
  tags: ['autodocs'],
  parameters: {
    appRouter: true,
    controls: { exclude: FRAME_CONTROLS_EXCLUDE },
  },
  args: { ...frameArgs(), ...CONFIGURING },
  render: (args) => <FrameStory session={args} />,
} satisfies Meta<typeof PlayFriendScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A friend has taken the other seat and both are ready: every seat is filled and Start is the one filled command. */
export const HostReadyToStart: Story = {};

/** Starting with a friend: Start begins the game, and the first move lands on the board. */
export const StartAndPlay: Story = {
  render: (args) => <GameSessionStartExample session={args} />,
};

/** The host can adjust the clock and rules directly. */
export const HostWithOptions: Story = { args: FRAME_WITH_OPTIONS };

/** An open seat while the host gets ready. */
export const WaitingForPlayers: Story = {
  args: {
    status: status({
      lineup: 'Red circle: avery. Yellow diamond: Open place.',
      description: 'Waiting for participants and readiness.',
      actor: 'none',
    }),
    setup: setup(
      [
        { ...HOST_SEAT, ready: false },
        setupSeat(OPEN_SEAT, { choices: HOST_CHOICES }),
      ],
      {
        options: HOST_CLOCK_ONLY,
        start: {
          reason: { kind: 'open-seats', count: 1 },
          hostStarts: false,
          readiness: { ready: false, blocked: false },
          canStart: true,
        },
      }
    ),
  },
};

/** An invitation is out: its seat says who was invited, and Start waits for the answer. */
export const InvitationPending: Story = {
  args: {
    setup: setup([HOST_SEAT, INVITED_SEAT], {
      start: {
        reason: { kind: 'invitations', count: 1 },
        hostStarts: false,
        readiness: { ready: true, blocked: false },
        canStart: true,
      },
    }),
  },
};

/** The invited person answers where they land: accept to take the seat, or decline. */
export const InvitedToPlay: Story = {
  args: {
    viewerSide: null,
    play: FRAME_NO_PLAY,
    setup: setup(
      [
        setupSeat(AVERY, { host: true, ready: true }),
        setupSeat(
          seat(
            'black',
            { kind: 'invitation', person: PEOPLE.jordan },
            'jordan_plays'
          ),
          {
            invitation: {
              mine: true,
              inviter: PEOPLE.avery,
              inviterName: 'avery',
              canAnswer: true,
              canRevoke: false,
            },
          }
        ),
      ],
      {
        viewerNotice: "You're watching this game.",
        start: {
          reason: { kind: 'invitations', count: 1 },
          hostStarts: false,
          readiness: null,
          canStart: false,
        },
      }
    ),
  },
};

/** The host changed the clock while the first answer was in transit. */
export const InvitationChanged: Story = {
  args: {
    ...InvitedToPlay.args,
    status: status({ minutes: 7, increment: 11 }),
  },
  render: (args) => {
    const [changed, setChanged] = createSignal(false);
    return (
      <FrameStory
        session={args}
        changes={
          changed()
            ? {
                status: status({ minutes: 3, increment: 2 }),
                error: 'The game choices changed. Review them and try again.',
              }
            : {
                onChoose: async (choice) => {
                  await args.onChoose(choice);
                  setChanged(true);
                },
              }
        }
      />
    );
  },
  play: async ({ canvas }) => {
    const accept = await canvas.findByRole('button', { name: 'Accept' });
    await expect(accept).toHaveAccessibleDescription(
      /Yellow diamond.*7 min \+ 11 sec/
    );
    await userEvent.click(accept);
    const review = await canvas.findByRole('button', {
      name: 'Review changes',
    });
    await expect(review).toHaveAccessibleDescription(
      /Yellow diamond.*3 min \+ 2 sec.*Previously 7 min \+ 11 sec/
    );
    await expect(canvas.queryByRole('button', { name: 'Accept' })).toBeNull();
  },
};

/** A seated guest: their own seat is marked, getting ready is their one command, and the host starts. */
export const GuestSeated: Story = { args: FRAME_GUEST };

/** A seated guest who is ready waits for the host, and may take readiness back. */
export const GuestReady: Story = {
  args: {
    ...FRAME_GUEST,
    setup: setup(
      [
        setupSeat(AVERY, { host: true, ready: true }),
        setupSeat(JORDAN, {
          visiting: true,
          own: true,
          ready: true,
          canLeave: true,
        }),
      ],
      {
        start: {
          reason: null,
          hostStarts: true,
          readiness: { ready: true, blocked: false },
          canStart: false,
        },
      }
    ),
  },
};

/** A member with a seat open to them: Take a seat is the one filled command, or they stay to watch. */
export const MemberMayTakeSeat: Story = {
  args: {
    viewerSide: null,
    play: FRAME_NO_PLAY,
    setup: setup(
      [
        setupSeat(AVERY, { host: true, ready: true }),
        setupSeat(OPEN_SEAT, { canSit: true }),
      ],
      {
        viewerNotice: 'Sit in an open seat to play, or stay to watch.',
        takeSeat: 'black',
        start: {
          reason: { kind: 'open-seats', count: 1 },
          hostStarts: false,
          readiness: null,
          canStart: false,
        },
      }
    ),
  },
};

/** Every seat is taken: the person is told they will watch, and no row opens. */
export const AllSeatsTaken: Story = {
  args: {
    viewerSide: null,
    play: FRAME_NO_PLAY,
    setup: setup(
      [
        setupSeat(AVERY, { host: true, ready: true }),
        setupSeat(JORDAN, { ready: true }),
      ],
      {
        viewerNotice: "All seats are taken. You'll watch.",
        start: {
          reason: null,
          hostStarts: false,
          readiness: null,
          canStart: false,
        },
      }
    ),
  },
};

/** A timed game while set up: the host reads the time once, in the clock fields. */
export const TimedSetup: Story = {
  args: FRAME_TIMED,
  play: async ({ canvas }) => {
    await expect(canvas.queryByTestId('game-session-white-clock')).toBeNull();
    await expect(canvas.getByTestId('game-session-minutes')).toBeVisible();
  },
};

/** A guest cannot open the settings, so the heading says how much time each player has. */
export const TimedGuest: Story = {
  args: FRAME_TIMED_GUEST,
  play: async ({ canvas }) => {
    await expect(canvas.getByText(/10 min \+ 5 sec/)).toBeVisible();
    await expect(canvas.queryByTestId('game-session-black-clock')).toBeNull();
  },
};

/** A guest on this device and a closed seat, the other ways to fill a place. */
export const LocalAndClosedSeats: Story = {
  args: {
    sides: ['white', 'black', 'red'],
    setup: setup(
      [
        HOST_SEAT,
        setupSeat(seat('black', { kind: 'local' }, 'Player on this device'), {
          ready: true,
          choices: HOST_CHOICES,
        }),
        setupSeat(seat('red', { kind: 'closed' }, 'Closed place'), {
          choices: HOST_CHOICES,
        }),
      ],
      {
        options: HOST_CLOCK_ONLY,
        start: {
          reason: { kind: 'incomplete', count: 1 },
          hostStarts: false,
          readiness: { ready: true, blocked: false },
          canStart: true,
        },
      }
    ),
  },
};

/** Four seats part-way there: who is ready, who is not and which seat is open, with Start in view beside them. */
export const FourSeats: Story = { args: FRAME_FOUR_SEATS };

/** Offline while setting up: the notice says changes need the connection. */
export const ConnectionNeeded: Story = { args: { connection: 'needed' } };

/** A refused choice is said at the top of the lobby, with every row still there to try again. */
export const ChoiceRefused: Story = {
  args: { error: 'That seat was just taken by someone else.' },
};

/** Long names leave the tags and seat controls visible. */
export const LongContent: Story = {
  args: {
    title: 'Connect Four: the extended tournament edition',
    people: LONG_NAMED_PEOPLE,
    setup: setup([
      setupSeat(AVERY_LONG, {
        host: true,
        own: true,
        ready: true,
        choices: HOST_CHOICES,
      }),
      setupSeat(JORDAN_LONG, { ready: true, choices: HOST_CHOICES }),
    ]),
  },
};

/** Open a seat to invite someone without moving the roster. */
export const OpenSeat: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      await canvas.findByTestId('game-session-black-choices')
    );
    await expect(
      (await canvas.findAllByTestId('game-session-black-invitable'))[0]
    ).toBeVisible();
  },
};

/** Choose difficulty and start from one column. */
export const BotDifficulty: Story = {
  render: (args) => <BotDifficultyExample session={args} />,
};

export const BotTable: Story = {
  args: BOT_CONFIGURING,
  render: (args) => <FrameStory session={args} mode="vs-bot" />,
};

/**
 * Alone with bots, nobody else's readiness is waited for: Start game is the
 * one command, and takes the creator's own readiness with it.
 */
export const BotTableStartsInOnePress: Story = {
  args: {
    ...BOT_CONFIGURING,
    setup: setup([{ ...HOST_SEAT, ready: false }, BOT_SEAT], {
      options: HOST_CLOCK_ONLY,
      start: {
        reason: { kind: 'unready', count: 1 },
        hostStarts: false,
        readiness: { ready: false, blocked: false },
        canStart: true,
      },
    }),
  },
  render: (args) => <FrameStory session={args} mode="vs-bot" />,
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByTestId('game-session-ready')).toBeNull();
    await userEvent.click(await canvas.findByTestId('game-session-start'));
    await expect(args.onStartBots).toHaveBeenCalledTimes(1);
    await expect(args.onChoose).not.toHaveBeenCalled();
  },
};

/**
 * The person opened Quoridor while a game of Connect Four is still being
 * set up: the lobby shown is that game's, and says what has to happen first.
 */
export const OtherGameBeingSetUp: Story = {
  render: (args) => (
    <StoryOtherGame
      opened="Quoridor"
      shown="Connect Four"
      situation={{ kind: 'setting-up' }}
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

function heartsSeat(player: FrameSetupSeat): FrameSetupSeat {
  const names = { white: 'South', black: 'West', red: 'North', blue: 'East' };
  return {
    ...player,
    sideLabel: names[player.side],
    participant: { gameId: games.hearts, side: player.side },
  };
}

function botSeat(
  side: 'black' | 'red' | 'blue',
  level: 'easy' | 'medium' | 'hard'
): FrameSetupSeat {
  return setupSeat(seat(side, { kind: 'bot', level }, `Bot (${level})`), {
    ready: true,
    choices: { ...BOT_CHOICES, difficulty: level },
  });
}

/**
 * Set each opponent’s strength independently before starting Hearts.
 */
export const BotTableManyBots: Story = {
  args: {
    title: 'Hearts',
    goal: 'Avoid the hearts and the queen of spades. The lowest score wins.',
    sides: ['white', 'black', 'red', 'blue'],
    status: status({
      lineup:
        'South: avery. West: Bot (easy). North: Bot (medium). East: Bot (hard).',
      description: 'Ready to start.',
      actor: 'none',
      ready: true,
    }),
    setup: setup(
      [
        HOST_SEAT,
        botSeat('black', 'easy'),
        botSeat('red', 'medium'),
        botSeat('blue', 'hard'),
      ].map(heartsSeat),
      { options: null }
    ),
  },
  render: (args) => (
    <FrameStory session={args} mode="vs-bot" gameId={games.hearts} />
  ),
};

/**
 * Someone in the space watches another person set up a bot game: no
 * commands, only what is chosen and that the host starts it.
 */
export const WatchingBotSetup: Story = {
  args: {
    viewerSide: null,
    play: FRAME_NO_PLAY,
    status: status({
      lineup: 'Red circle: jordan_plays. Yellow diamond: Bot (medium).',
      description: 'Waiting for participants and readiness.',
      actor: 'none',
    }),
    setup: setup(
      [
        setupSeat(seat('white', person('jordan'), 'jordan_plays'), {
          host: true,
        }),
        setupSeat(
          seat('black', { kind: 'bot', level: 'medium' }, 'Bot (medium)'),
          {
            ready: true,
          }
        ),
      ],
      {
        viewerNotice: "You're watching this game.",
        options: { ...HOST_CLOCK_ONLY, editable: false },
        start: {
          reason: { kind: 'unready', count: 1 },
          hostStarts: false,
          readiness: null,
          canStart: false,
        },
      }
    ),
  },
  render: (args) => <FrameStory session={args} mode="vs-bot" />,
};

/** Two friends share a four-seat table with independently configured bots. */
export const FriendsAndBots: Story = {
  args: {
    title: 'Hearts',
    goal: 'Avoid the hearts and the queen of spades. The lowest score wins.',
    sides: ['white', 'black', 'red', 'blue'],
    status: status({
      lineup:
        'South: avery. West: jordan_plays. North: Bot (easy). East: Bot (hard).',
      description: 'Ready to start.',
      actor: 'none',
      ready: true,
    }),
    setup: setup(
      [
        HOST_SEAT,
        setupSeat(JORDAN, { ready: true, choices: HOST_CHOICES }),
        botSeat('red', 'easy'),
        botSeat('blue', 'hard'),
      ].map(heartsSeat),
      { options: null }
    ),
  },
  render: (args) => <FrameStory session={args} gameId={games.hearts} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByTestId('game-session-red-choices')
    );
    await expect(
      await within(canvasElement.ownerDocument.body).findByTestId(
        'game-session-red-holder'
      )
    ).toHaveAttribute('data-value', 'easy');
  },
};

/** A simulated friend joins ready. Start play from the same setup. */
export const FriendsNavigation: Story = {
  render: (args) => <FriendsNavigationExample session={args} />,
  play: async ({ canvas }) => {
    await expect(canvas.getByTestId('choice-friends')).toBeVisible();
  },
};
