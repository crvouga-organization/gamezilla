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
import type {
  FramePlay,
  FramePlaySetup,
  FrameTable,
} from './game-frame-view-types';
import { StoryRoundTable } from './game-session-round-table.example';
import type { GameSessionScreenViewProps } from './game-session-screen-view';
import { StorySetupBoard } from './game-session-setup-board.example';
import { PlayFriendScreenView } from './play-friend-screen-view';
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

const BOARD_TABLE: FrameTable = {
  shape: 'board',
  near: playSeat(
    seat('white', person('avery'), 'avery', { value: '4:12', active: false }),
    { committed: true, facts: ['North'] }
  ),
  others: [
    playSeat(JORDAN, { facts: ['East'], deciding: true }),
    playSeat(seat('red', person('morgan'), 'morgan'), {
      facts: ['South'],
      state: { kind: 'reconnecting', label: 'Away' },
    }),
    playSeat(seat('blue', person('robin'), 'robin'), {
      facts: ['West'],
      standIn: true,
    }),
  ],
};

const ARRANGING: FramePlaySetup = {
  showBoard: true,
  choosing: true,
  complete: false,
  ready: false,
  allReady: false,
  locked: false,
  manyPlayers: false,
};

/** Arranging a private setup before the first move; it is not complete yet. */
export const PrivateSetup: Story = {
  args: { playSetup: ARRANGING, record: record([]) },
  render: (args) => (
    <FrameStory
      session={args}
      changes={{
        get setupBoard() {
          return <StorySetupBoard placed={4} locked={false} />;
        },
      }}
    />
  ),
};

/** The private setup is complete and ready to confirm. */
export const PrivateSetupComplete: Story = {
  args: { playSetup: { ...ARRANGING, complete: true }, record: record([]) },
  render: (args) => (
    <FrameStory
      session={args}
      changes={{
        get setupBoard() {
          return <StorySetupBoard placed={7} locked={false} />;
        },
      }}
    />
  ),
};

/** The viewer confirmed their setup, which is locked while the other player arranges. */
export const PrivateSetupWaiting: Story = {
  args: {
    playSetup: {
      ...ARRANGING,
      choosing: false,
      complete: true,
      ready: true,
      locked: true,
    },
    record: record([]),
  },
  render: (args) => (
    <FrameStory
      session={args}
      changes={{
        get setupBoard() {
          return <StorySetupBoard placed={7} locked={true} />;
        },
      }}
    />
  ),
};

/** A person watching while both players arrange their setups in private. */
export const PrivateSetupWatched: Story = {
  args: {
    viewerSide: null,
    play: FRAME_NO_PLAY,
    playSetup: { ...ARRANGING, showBoard: false, choosing: false },
    record: record([]),
  },
  render: (args) => onBoard([])(args),
};

/** A private setup in a game with a bot, confirmed with the same two commands. */
export const PrivateSetupAgainstBot: Story = {
  args: {
    playSetup: { ...ARRANGING, complete: true },
    record: record([]),
    table: {
      shape: 'strip',
      near: playSeat(AVERY),
      others: [playSeat(BOT)],
    },
  },
  render: (args) => (
    <FrameStory
      session={args}
      mode="vs-bot"
      changes={{
        get setupBoard() {
          return <StorySetupBoard placed={7} locked={false} />;
        },
      }}
    />
  ),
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
  args: { table: BOARD_TABLE },
  render: (args) => (
    <FrameStory
      session={args}
      changes={{
        get board() {
          return <StoryRoundTable moves={MID_GAME_MOVES} />;
        },
      }}
    />
  ),
};
