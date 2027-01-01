import { games } from '@product/game-ui-client/testing/examples/game-ids';
import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { FrameStory, onBoard, onReview } from './game-frame-board.example';
import { FRAME_NO_PLAY } from './game-frame-empty';
import {
  AVERY,
  BOT,
  FRAME_CONTROLS_EXCLUDE,
  frameArgs,
  JORDAN,
  MID_GAME_MOVES,
  MID_GAME_RECORD,
  MORGAN,
  PEOPLE,
  FRAME_PLAYING as PLAYING,
  person,
  playSeat,
  record,
  seat,
  status,
  WATCHED_LINEUP,
} from './game-frame-story.example';
import type { FramePlay, FrameTable } from './game-frame-view-types';
import { StoryRoundTable } from './game-session-round-table.example';
import type { GameSessionScreenViewProps } from './game-session-screen-view';
import {
  createStoryFleet,
  FLEET_STORY,
  type FleetState,
  StoryFleetBoard,
} from './game-session-setup-board.example';
import { PlayFriendScreenView } from './session-screen-view';
import { inputWithin } from './story-field.example';

const meta = {
  id: 'screens-game-sessions-turns',
  title: 'Screens/Space/Game sessions/Turns and requests',
  component: PlayFriendScreenView,
  tags: ['autodocs', 'viewport-native-height'],
  parameters: {
    appRouter: true,
    controls: { exclude: FRAME_CONTROLS_EXCLUDE },
  },
  args: { ...frameArgs(), ...PLAYING },
  render: (args) => onBoard(MID_GAME_MOVES)(args),
} satisfies Meta<typeof PlayFriendScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

const pageOf = (canvasElement: HTMLElement) =>
  within(canvasElement.ownerDocument.body);

async function command(canvasElement: HTMLElement, testId: string) {
  const page = pageOf(canvasElement);
  const menu = page.queryByTestId('game-session-commands');
  if (menu !== null) await userEvent.click(menu);
  return page.findByTestId(testId);
}

function undo(
  action: NonNullable<FramePlay['undo']>['action'],
  accepted = 1
): NonNullable<FramePlay['undo']> {
  return { action, ply: MID_GAME_MOVES.length, accepted, total: 2 };
}

/** A watcher of a game with its own words for a turn still reads that they are watching. */
export const WatchingOwnWords: Story = {
  args: {
    viewerSide: null,
    watchers: 3,
    table: {
      shape: 'strip',
      near: playSeat(MORGAN, { deciding: true }),
      others: [playSeat(JORDAN)],
    },
    play: FRAME_NO_PLAY,
    status: status({
      lineup: WATCHED_LINEUP,
      actor: 'none',
      description: 'morgan to play a club.',
      plainTurn: false,
    }),
  },
};

/** A move against the bot is on its way: Resign keeps its place, held until the move has gone through. */
export const BotGameSendingMove: Story = {
  args: {
    status: status({
      lineup: 'Red circle: avery. Yellow diamond: Bot (medium).',
      sending: true,
      actor: 'none',
    }),
    table: { shape: 'strip', near: playSeat(AVERY), others: [playSeat(BOT)] },
    play: { ...FRAME_NO_PLAY, heldResign: true },
  },
  render: (args) => onBoard(MID_GAME_MOVES, 'vs-bot')(args),
  play: async ({ canvasElement }) => {
    await expect(
      await pageOf(canvasElement).findByTestId('play-bots-resign-held')
    ).toBeDisabled();
  },
};

/** Asking the table to undo the last move: what the request does, before it is sent. */
export const RequestTakeback: Story = {
  args: {
    play: { ...FRAME_NO_PLAY, canResign: true, undo: undo('request', 0) },
  },
  play: async ({ canvasElement }) => {
    await expect(
      await command(canvasElement, 'game-session-request-undo')
    ).toBeVisible();
  },
};

/** The opponent asks to undo the last move: approve or decline it. */
export const AnswerTakeback: Story = {
  args: { play: { ...FRAME_NO_PLAY, canResign: true, undo: undo('answer') } },
  play: async ({ canvasElement }) => {
    await expect(
      await pageOf(canvasElement).findByTestId('game-session-approve-undo')
    ).toBeVisible();
  },
};

/** The viewer's own request waits for the others and can be withdrawn. */
export const TakebackPending: Story = {
  args: {
    play: { ...FRAME_NO_PLAY, canResign: true, undo: undo('withdraw') },
  },
  play: async ({ canvasElement }) => {
    await expect(
      await pageOf(canvasElement).findByTestId('game-session-withdraw-undo')
    ).toBeVisible();
  },
};

/** Two people share this device: undoing a move is asked about first. */
export const UndoAsked: Story = {
  args: { play: { ...FRAME_NO_PLAY, canTakeBack: true, canCancel: true } },
  play: async ({ canvasElement }) => {
    await userEvent.click(
      await command(canvasElement, 'game-session-takeback')
    );
    await expect(
      await pageOf(canvasElement).findByTestId('game-session-takeback-confirm')
    ).toBeVisible();
  },
};

/** The move could not be undone; the dialog says so and lets the person try again. */
export const UndoFailed: Story = {
  args: {
    ...UndoAsked.args,
    onChoose: () => Promise.reject(new Error('The room refused')),
  },
  play: async ({ canvasElement }) => {
    const page = pageOf(canvasElement);
    await userEvent.click(
      await command(canvasElement, 'game-session-takeback')
    );
    await userEvent.click(
      await page.findByTestId('game-session-takeback-confirm')
    );
    await expect(
      await page.findByText('Could not undo the last move')
    ).toBeVisible();
  },
};

/** Before anyone may resign, the game itself can be called off from its commands. */
export const CancelAvailable: Story = {
  args: {
    play: { ...FRAME_NO_PLAY, canCancel: true },
    record: record([]),
  },
  render: (args) => onBoard([])(args),
  play: async ({ canvasElement }) => {
    await expect(
      await command(canvasElement, 'game-session-cancel')
    ).toBeVisible();
  },
};

/** A friend's seat at a bot table stayed empty too long: the win can be claimed. */
export const BotTableClaimWin: Story = {
  args: {
    status: status({ actor: 'none' }),
    table: {
      shape: 'strip',
      near: playSeat(AVERY),
      others: [
        playSeat(JORDAN, {
          deciding: true,
          state: { kind: 'reconnecting', label: 'Away' },
        }),
      ],
    },
    play: {
      ...FRAME_NO_PLAY,
      canClaimWin: true,
      canResign: true,
      away: {
        person: PEOPLE.jordan,
        plainName: 'jordan_plays',
        twoSided: true,
      },
    },
  },
  render: (args) => onBoard(MID_GAME_MOVES, 'vs-bot')(args),
};

/** Everyone chooses in secret: seats say who has chosen, with the game's own facts. */
export const SecretChoices: Story = {
  args: {
    status: status({ minutes: 5 }),
    table: {
      shape: 'strip',
      near: playSeat(
        seat('white', person('avery'), 'avery', {
          value: '4:12',
          active: false,
        }),
        { choosing: true, facts: ['3 cards'] }
      ),
      others: [
        playSeat(
          seat('black', person('jordan'), 'jordan_plays', {
            value: '3:40',
            active: false,
          }),
          { committed: true, facts: ['2 cards'] }
        ),
        playSeat(seat('red', person('morgan'), 'morgan'), {
          standIn: true,
          state: { kind: 'reconnecting', label: 'Away' },
        }),
      ],
    },
  },
};

function tableSeat(base: typeof AVERY, sideLabel: string) {
  return playSeat(base, {
    sideLabel,
    participant: { gameId: games.hearts, side: base.side },
    facts: ['3 cards'],
    deciding: base.side === 'black',
  });
}

const BOARD_TABLE: FrameTable = {
  shape: 'board',
  near: tableSeat(AVERY, 'South'),
  others: [
    tableSeat(JORDAN, 'West'),
    {
      ...tableSeat(seat('red', person('morgan'), 'morgan'), 'North'),
      state: { kind: 'reconnecting', label: 'Away' },
    },
    {
      ...tableSeat(seat('blue', person('robin'), 'robin'), 'East'),
      standIn: true,
    },
  ],
};

function fleetSeat(base: typeof AVERY, ready: boolean) {
  return playSeat(base, {
    privateSetup: true,
    participant: { gameId: games.battleship, side: base.side },
    sideLabel: base.side === 'white' ? 'Blue fleet' : 'Red fleet',
    choosing: !ready,
    committed: ready,
  });
}

function fleetChanges(
  args: GameSessionScreenViewProps,
  state: FleetState,
  bot: boolean
): Partial<GameSessionScreenViewProps> {
  const fleet = createStoryFleet(state, () => args.connection === 'needed');
  return {
    get table() {
      return {
        shape: 'strip' as const,
        near: fleetSeat(AVERY, fleet.ready()),
        others: [fleetSeat(bot ? BOT : JORDAN, bot)],
      };
    },
    get playSetup() {
      return {
        showBoard: !fleet.watching,
        choosing: fleet.choosing(),
        complete: fleet.complete(),
        ready: fleet.ready(),
        allReady: bot && fleet.ready(),
        locked: fleet.locked(),
        manyPlayers: false,
      };
    },
    get board() {
      return (
        <StoryFleetBoard testId="game-session-board" setup={null} locked />
      );
    },
    get setupBoard() {
      return (
        <StoryFleetBoard
          testId="game-session-setup"
          setup={fleet.draft()}
          locked={fleet.locked()}
          onChange={fleet.arrange}
        />
      );
    },
    onRandomSetup: async () => {
      await args.onRandomSetup();
      fleet.shuffle();
    },
    onChooseSetup: async () => {
      await args.onChooseSetup?.();
      fleet.confirm();
    },
  };
}

function fleetStory(state: FleetState, bot = false): Story {
  const watching = state === 'watching';
  const opponent = bot ? BOT : JORDAN;
  return {
    parameters: FLEET_STORY.parameters,
    args: {
      title: FLEET_STORY.title,
      goal: FLEET_STORY.goal,
      ruleReminder: 'Each ship needs a straight line of open squares.',
      viewerSide: watching ? null : 'white',
      play: watching ? FRAME_NO_PLAY : { ...FRAME_NO_PLAY, canCancel: true },
      record: null,
      status: status({
        lineup: `Blue fleet: avery. Red fleet: ${opponent.plainName}.`,
        description: 'The players are arranging their fleets in private.',
        actor: 'none',
        plainTurn: false,
      }),
    },
    render: (args) => (
      <FrameStory
        session={args}
        mode={bot ? 'vs-bot' : 'vs-human'}
        gameId={games.battleship}
        changes={fleetChanges(args, state, bot)}
      />
    ),
  };
}

/** Arranging a private setup before the first move. */
export const PrivateSetup: Story = {
  ...fleetStory('choosing'),
  play: async ({ canvasElement }) => {
    const page = pageOf(canvasElement);
    await expect(await page.findByLabelText('B2: Carrier')).toBeVisible();
    const cell = page.getByLabelText('A1: open water').getBoundingClientRect();
    await expect(Math.min(cell.width, cell.height)).toBeGreaterThanOrEqual(24);
    await expect(page.getByTestId('game-session-setup-choose')).toBeDisabled();
  },
};

/** The private setup is complete and ready to confirm. */
export const PrivateSetupComplete: Story = { ...fleetStory('complete') };

/** The viewer confirmed their setup, which is locked while the other player arranges. */
export const PrivateSetupWaiting: Story = { ...fleetStory('waiting') };

/** A person watching while both players arrange their setups in private. */
export const PrivateSetupWatched: Story = {
  ...fleetStory('watching'),
  play: async ({ canvasElement }) => {
    const page = pageOf(canvasElement);
    const board = await page.findByLabelText('Fleet positions hidden');
    await expect(within(board).getAllByLabelText(/open water/)).toHaveLength(
      100
    );
    await expect(page.queryByTestId('game-session-setup')).toBeNull();
    await expect(page.queryByTestId('game-session-setup-choose')).toBeNull();
    await expect(page.queryByTestId('game-session-setup-random')).toBeNull();
  },
};

/** A private setup in a game with a bot, confirmed with the same two commands. */
export const PrivateSetupAgainstBot: Story = {
  ...fleetStory('complete', true),
};

/** Nothing can be asked of the table right now; the player can still turn the board. */
export const OnlyBoardControls: Story = {
  args: {
    canFlip: true,
    play: FRAME_NO_PLAY,
    record: { ...record(MID_GAME_RECORD), history: false },
  },
};

/** A device following the host sees the board and whose turn it is, without commands. */
export const FollowingDevice: Story = {
  globals: { spaceViewpoint: 'hostMirror' },
  parameters: {
    storyRoute: {
      pathname: '/space/story-room',
      tab: false,
      spaceBody: 'shell',
      spaceTitle: 'Connect Four',
    },
  },
  play: async ({ canvasElement }) => {
    await expect(
      await pageOf(canvasElement).findByText('avery to move.')
    ).toBeVisible();
  },
};

const reviewArgs = {
  record: {
    ...record(MID_GAME_RECORD),
    earlier: ['game-2', 'game-1'],
    displayedPly: 3,
  },
} satisfies Partial<GameSessionScreenViewProps>;

async function openMoves(canvasElement: HTMLElement) {
  const page = pageOf(canvasElement);
  await userEvent.click(await page.findByTestId('board-moves'));
  await userEvent.click(await page.findByTestId('game-session-all-moves'));
  await expect(
    await pageOf(canvasElement).findByTestId('game-session-back-to-live')
  ).toBeVisible();
}

/** Finding a move while reviewing: choose the game, then go to a move number. */
export const FindMove: Story = {
  args: reviewArgs,
  render: (args) => onReview(MID_GAME_MOVES)(args),
  play: async ({ canvasElement, args }) => {
    const page = pageOf(canvasElement);
    await openMoves(canvasElement);
    await userEvent.click(await page.findByTestId('game-session-go-to-move'));
    const field = inputWithin(
      await page.findByTestId('game-session-review-ply')
    );
    await userEvent.clear(field);
    await userEvent.type(field, '5');
    await userEvent.click(page.getByTestId('game-session-review-seek'));
    await expect(args.onSeek).toHaveBeenCalledWith(5);
    await expect(page.getByTestId('game-session-history')).toBeVisible();
  },
};

/** The move number does not exist; the review says so beside the field. */
export const FindMoveInvalid: Story = {
  args: {
    record: {
      ...reviewArgs.record,
      error: 'Enter a whole number from 0 to 8.',
    },
  },
  render: (args) => onReview(MID_GAME_MOVES)(args),
  play: async ({ canvasElement }) => {
    await openMoves(canvasElement);
    await userEvent.click(
      await pageOf(canvasElement).findByTestId('game-session-go-to-move')
    );
    await expect(
      await pageOf(canvasElement).findByText(/Enter a whole number from 0 to 8/)
    ).toBeVisible();
  },
};

/** Every review steps by button and by arrow key, whatever board the game draws. */
export const StepWithKeys: Story = {
  args: reviewArgs,
  render: (args) => onReview(MID_GAME_MOVES)(args),
  play: async ({ canvasElement, args }) => {
    await openMoves(canvasElement);
    const page = pageOf(canvasElement);
    await expect(
      await page.findByTestId('game-session-review-back')
    ).toBeVisible();
    await userEvent.keyboard('{ArrowLeft}');
    await expect(args.onSeek).toHaveBeenLastCalledWith(2);
  },
};

/** The board draws the table itself, with every player at their own place. */
export const PlayersOnBoard: Story = {
  args: {
    title: 'Hearts',
    goal: 'Avoid hearts and the queen of spades. The lowest score wins.',
    ruleReminder: 'Follow suit if you can.',
    sides: ['white', 'black', 'red', 'blue'],
    table: BOARD_TABLE,
    status: status({
      lineup: 'South: avery. West: jordan_plays. North: morgan. East: robin.',
      description: 'jordan_plays leads the next trick.',
      actor: 'none',
    }),
    record: null,
  },
  render: (args) => (
    <FrameStory
      gameId={games.hearts}
      session={args}
      changes={{
        get board() {
          return <StoryRoundTable testId="game-session-board" />;
        },
      }}
    />
  ),
};
