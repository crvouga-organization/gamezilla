import { present } from '@platform/assert-shared/present';
import { games } from '@product/game-ui-client/testing/examples/game-ids';
import { createSignal, merge } from 'solid-js';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { ConnectFourStoryBoard } from './connect-four-story-board.example';
import {
  AVERY_LONG,
  JORDAN_LONG,
  LONG_NAMED_PEOPLE,
  PEOPLE,
  WON_LINE,
  WON_MOVES,
} from './game-frame-story.example';
import {
  createHistoryControls,
  GameHistoryScreenView,
} from './game-history-screen-view';
import {
  type GameReplayMove,
  type GameReplayPlayer,
  GameReplayScreenView,
  type GameReplayScreenViewProps,
} from './game-replay-screen-view';
import { checkMoveTarget } from './game-session-geometry.example';
import { ReplayProfileLinks } from './replay-profiles';

const RED = { gameId: games.connectFour, side: 'white' } as const;
const YELLOW = { gameId: games.connectFour, side: 'black' } as const;

const PLAYERS: readonly GameReplayPlayer[] = [
  {
    person: PEOPLE.avery,
    plainName: 'avery',
    bot: false,
    local: false,
    sideLabel: 'Red circle',
    participant: RED,
    winner: true,
    you: true,
  },
  {
    person: PEOPLE.jordan,
    plainName: 'jordan_plays',
    bot: false,
    local: false,
    sideLabel: 'Yellow diamond',
    participant: YELLOW,
    winner: false,
    you: false,
  },
];

const MOVES: readonly GameReplayMove[] = WON_MOVES.map((column, index) => ({
  label: String(column + 1),
  ...(index % 2 === 0
    ? { sideLabel: 'Red circle', participant: RED }
    : { sideLabel: 'Yellow diamond', participant: YELLOW }),
}));

function atPly(args: GameReplayScreenViewProps) {
  const moves = WON_MOVES.slice(0, args.ply);
  return (
    <GameReplayScreenView
      onStudy={args.onStudy}
      players={args.players}
      outcome={args.outcome}
      endedAt={args.endedAt}
      ply={args.ply}
      moves={args.moves}
      moveHeading={args.moveHeading}
      review={args.review}
      reportOpen={args.reportOpen}
      people={args.people}
      bookmark={args.bookmark}
      profiles={args.profiles}
      onExplore={args.onExplore}
      notation={args.notation}
      copyNotation={args.copyNotation}
      scored={args.scored}
      onSeek={args.onSeek}
      onBack={args.onBack}
      position={`fixture:${String(args.ply)}`}
      board={
        <ConnectFourStoryBoard
          moves={moves}
          winning={args.ply === WON_MOVES.length ? WON_LINE : undefined}
        />
      }
    />
  );
}

const meta = {
  id: 'screens-history-replay',
  title: 'Screens/Space/History/Replay',
  component: GameReplayScreenView,
  tags: ['autodocs'],
  parameters: {
    appRouter: true,
    controls: { exclude: ['board', 'position', 'players', 'moves'] },
  },
  args: {
    players: PLAYERS,
    outcome: 'won',
    endedAt: new Date(1_700_000_000_000 - 2 * 3_600_000).toISOString(),
    ply: WON_MOVES.length,
    moves: MOVES,
    moveHeading: 'Column',
    position: '',
    board: null,
    onSeek: fn(),
    onBack: fn(),
  },
  render: (args) => atPly(args),
} satisfies Meta<typeof GameReplayScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A replay opens on the final position; the steps forward are held back at the end. */
export const FinalPosition: Story = {};

export const BotOpponent: Story = {
  args: {
    players: PLAYERS.map((player) =>
      player.you
        ? player
        : { ...player, person: '', bot: true, plainName: 'Bot (medium)' }
    ),
  },
};

/** Stepping back through the game: every step is open. */
export const MidGame: Story = { args: { ply: 3 } };

/** The starting position: the steps back are held back. */
export const Start: Story = { args: { ply: 0 } };

/** A game someone else played: both players named, the winner said in full. */
export const Watched: Story = {
  args: {
    outcome: null,
    players: PLAYERS.map((player) => ({ ...player, you: false })),
  },
};

/** A game cancelled before its first move: there is nothing to step through. */
export const NoMoves: Story = {
  args: {
    ply: 0,
    moves: [],
    outcome: 'cancelled',
    players: PLAYERS.map((player) => ({ ...player, winner: false })),
  },
};

/** Pressing a move in the list shows the board after it. */
export const JumpToMove: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const move = await canvas.findByTestId('game-history-review-move-3');
    await expect(move).toBeVisible();
    await userEvent.click(move);
    await expect(args.onSeek).toHaveBeenCalledWith(3);
  },
};

/** The left arrow key steps back one move. */
export const ArrowKeyStepsBack: Story = {
  play: async ({ args }) => {
    await userEvent.keyboard('{ArrowLeft}');
    await expect(args.onSeek).toHaveBeenCalledWith(WON_MOVES.length - 1);
  },
};

function historyJourney(args: GameReplayScreenViewProps) {
  const controls = createHistoryControls();
  const [open, setOpen] = createSignal(false);
  const [ply, setPly] = createSignal(WON_MOVES.length);
  return (
    <>
      {open() ? (
        atPly({
          ...args,
          ply: ply(),
          onSeek: setPly,
          onBack: () => {
            args.onBack();
            setOpen(false);
          },
        })
      ) : (
        <GameHistoryScreenView
          controls={controls}
          loading={false}
          statistics={{ wins: 1, losses: 0, draws: 0 }}
          records={[
            {
              id: 'game-1',
              players: [present(PLAYERS[1], 'PLAYERS[1]')],
              outcome: 'won',
              label: 'By four in a row',
              endedAt: args.endedAt,
            },
          ]}
          onSelect={() => {
            setPly(WON_MOVES.length);
            setOpen(true);
          }}
        />
      )}
    </>
  );
}

/**
 * The whole journey with the container's state: the list, a game opened
 * from it, any move shown, and back to the list. Automated walks drive it.
 */
export const Journey: Story = { render: historyJourney };

/** "All games" goes back to the list of finished games. */
export const BackToAllGames: Story = {
  render: historyJourney,
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByTestId('game-history-record'));
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Replay menu' })
    );
    const page = within(canvasElement.ownerDocument.body);
    const menu = await page.findByRole('dialog', { name: 'Replay menu' });
    await userEvent.click(
      within(menu).getByRole('button', { name: 'All games' })
    );
    await expect(args.onBack).toHaveBeenCalledTimes(1);
    await expect(
      await canvas.findByTestId('game-history-record')
    ).toBeVisible();
  },
};

const LONG_COLUMNS = [
  3, 2, 4, 1, 5, 0, 6, 3, 2, 4, 1, 5, 0, 6, 3, 2, 4, 1, 5, 0,
];
const LONG_MOVES: readonly GameReplayMove[] = LONG_COLUMNS.map(
  (column, index) => ({
    label: String(column + 1),
    ...(index % 2 === 0
      ? { sideLabel: 'Red circle', participant: RED }
      : { sideLabel: 'Yellow diamond', participant: YELLOW }),
  })
);

/** Move 11 stays in view with its notation and seat in a long replay. */
export const LongGame: Story = {
  args: {
    ply: 11,
    moves: LONG_MOVES,
    outcome: 'lost',
    people: LONG_NAMED_PEOPLE,
    players: PLAYERS.map((player) => ({
      ...player,
      plainName: player.you ? AVERY_LONG.plainName : JORDAN_LONG.plainName,
      winner: !player.you,
    })),
  },
  render: (args) => (
    <GameReplayScreenView
      onStudy={args.onStudy}
      players={args.players}
      outcome={args.outcome}
      endedAt={args.endedAt}
      ply={args.ply}
      moves={args.moves}
      moveHeading={args.moveHeading}
      review={args.review}
      reportOpen={args.reportOpen}
      people={args.people}
      onSeek={args.onSeek}
      onBack={args.onBack}
      position={`fixture:long:${String(args.ply)}`}
      board={<ConnectFourStoryBoard moves={LONG_COLUMNS.slice(0, args.ply)} />}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const list = await canvas.findByTestId('game-history-review-moves');
    const position = await canvas.findByTestId('game-history-review-move');
    const panel = present(
      position.closest('[data-game-information]'),
      'replay information'
    );
    await waitFor(() => {
      checkMoveTarget(list);
      const text = position.getBoundingClientRect();
      const room = panel.getBoundingClientRect();
      if (text.bottom > room.bottom + 1 || text.top < room.top - 1)
        throw new Error(
          'The move record must leave room for the replay status'
        );
    });
  },
};

/** A following device can focus the board without the replay title covering it. */
export const FollowingDevice: Story = {
  globals: { spaceViewpoint: 'hostMirror' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const focus = canvas.getByRole('button', { name: 'Focus board' });
    const heading = canvas.getByRole('heading', { name: 'vs jordan_plays' });
    await expect(heading).toBeVisible();
    focus.focus();
    await userEvent.keyboard('{Enter}');
    await expect(focus).toHaveAttribute('aria-pressed', 'true');
    await expect(heading).not.toBeVisible();
    const board = canvasElement.querySelector('[data-game-board]');
    await expect(board?.getBoundingClientRect().height).toBeGreaterThan(200);
    await userEvent.keyboard(' ');
    await expect(focus).toHaveAttribute('aria-pressed', 'false');
    await expect(heading).toBeVisible();
  },
};

async function openReplayMenu(canvasElement: HTMLElement) {
  await userEvent.click(
    await within(canvasElement).findByRole('button', { name: 'Replay menu' })
  );
  return within(
    await within(canvasElement.ownerDocument.body).findByRole('dialog', {
      name: 'Replay menu',
    })
  );
}

/** Everything the replay menu offers: save, copy, find the position, practice and the opponent. */
export const Menu: Story = {
  render: (args) =>
    atPly(
      merge(args, {
        get profiles() {
          return (
            <ReplayProfileLinks
              players={PLAYERS}
              people={[
                {
                  id: PEOPLE.jordan,
                  name: 'jordan_plays',
                  bot: false,
                  avatarConfig: null,
                },
              ]}
              allowed
              open={fn()}
            />
          );
        },
      })
    ),
  args: {
    bookmark: { active: true, ready: true, failed: false, toggle: fn() },
    notation: '4 3 5 3 6 3 7',
    copyNotation: async () => undefined,
    onExplore: fn(),
    onStudy: fn(),
  },
  play: async ({ canvasElement }) => {
    const menu = await openReplayMenu(canvasElement);
    await userEvent.click(menu.getByTestId('game-history-copy-notation'));
    await expect(await menu.findByText('Notation copied')).toBeVisible();
    await expect(menu.getByTestId('game-history-profile-black')).toBeVisible();
  },
};

/** The device would not save the game or take the copy; both can be tried again. */
export const MenuFailures: Story = {
  args: {
    bookmark: { active: false, ready: true, failed: true, toggle: fn() },
    notation: '4 3 5 3 6 3 7',
    copyNotation: async () => {
      throw new Error('The clipboard is not available');
    },
  },
  play: async ({ canvasElement }) => {
    const menu = await openReplayMenu(canvasElement);
    await userEvent.click(menu.getByTestId('game-history-copy-notation'));
    await expect(await menu.findByText('Copy failed. Retry')).toBeVisible();
  },
};

/** A timed game against a bot on a shared device: the clock after the move, and each player's time left. */
export const TimedGame: Story = {
  args: {
    players: [
      { ...present(PLAYERS[0], 'PLAYERS[0]'), remainingMs: 142_400 },
      {
        ...present(PLAYERS[1], 'PLAYERS[1]'),
        person: '',
        bot: true,
        plainName: 'Bot (medium)',
        remainingMs: 61_000,
      },
    ],
    moves: MOVES.map((move, index) => ({
      ...move,
      time: {
        side: index % 2 === 0 ? 'white' : 'black',
        sideLabel: move.sideLabel ?? '',
        spentMs: 2_400 + ((index * 5) % 7) * 3_150,
        remainingMs: 180_000 - index * 9_200,
      },
    })),
  },
};

/** The slowest turn of each player, to jump to. */
export const LongestTurns: Story = {
  args: { ...TimedGame.args },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(await page.findByTestId('game-history-longest'));
    const turn = await page.findByTestId('game-history-longest-white');
    await waitFor(() => expect(turn).toBeVisible());
  },
};

/** A scored game against someone who played on the same device, without an account. */
export const PlayerOnThisDevice: Story = {
  args: {
    scored: true,
    players: PLAYERS.map((player) =>
      player.you
        ? player
        : {
            ...player,
            person: '',
            local: true,
            plainName: 'Player on this device',
          }
    ),
  },
};
