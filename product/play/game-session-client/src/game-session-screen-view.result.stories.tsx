import { createSignal } from 'solid-js';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { botGameReview } from './companion-analysis-story.example';
import { ConnectFourStoryBoard } from './connect-four-story-board.example';
import {
  FrameStory,
  onBoard,
  onReview,
  playAgainStory,
} from './game-frame-board.example';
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
  OPPONENT_TURN_MOVES,
  FRAME_OVER as OVER,
  FRAME_PLAYING as PLAYING,
  person,
  playSeat,
  record,
  STANDINGS,
  seat,
  status,
  WATCHED_LINEUP,
  WON_MOVES,
} from './game-frame-story.example';
import type { FrameNext, FrameTable } from './game-frame-view-types';
import { expectReviewControls } from './game-session-geometry.example';
import { PlayFriendScreenView } from './session-screen-view';

const DRAWN_MOVES = '000000111111222222433333344444555555666666'
  .split('')
  .map(Number);

const next = (changes: Partial<FrameNext> = {}): FrameNext => ({
  plays: true,
  canCreate: true,
  reviewable: true,
  rematch: { state: 'offer', by: '', agreed: 0, total: 2 },
  ...changes,
});

const meta = {
  id: 'screens-game-sessions-result',
  title: 'Screens/Space/Game sessions/Result',
  component: PlayFriendScreenView,
  tags: ['autodocs', 'viewport-native-height'],
  parameters: {
    appRouter: true,
    controls: { exclude: FRAME_CONTROLS_EXCLUDE },
  },
  args: { ...frameArgs(), ...OVER },
  render: (args) => onBoard(WON_MOVES)(args),
} satisfies Meta<typeof PlayFriendScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The viewer won: the headline is theirs, Rematch is the one filled command, then the final board and the standings. */
export const YouWin: Story = {};

/** Play Bots: beating the bot, with the bot's name and picture in the standings. */
export const BotOpponent: Story = {
  render: (args) => onBoard(WON_MOVES, 'vs-bot')(args),
  args: {
    next: next({ rematch: { state: 'offer', by: '', agreed: 0, total: 1 } }),
    table: { shape: 'strip', near: playSeat(AVERY), others: [playSeat(BOT)] },
    result: {
      headline: 'You won',
      note: null,
      scoreLabel: null,
      standings: STANDINGS.map((row) =>
        row.you ? row : { ...row, name: BOT.plainName, holder: BOT.holder }
      ),
    },
  },
};

/** The companion has read the whole bot game: the result carries what it made of the play. */
export const BotGameReviewed: Story = {
  render: (args) => onBoard(WON_MOVES, 'vs-bot')(args),
  args: { ...BotOpponent.args, companionReview: botGameReview(WON_MOVES) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByTestId('play-bots-outcome')).toBeVisible();
    await userEvent.click(canvas.getByTestId('game-show-result'));
    const dialog = await canvas.findByRole('dialog', {
      name: 'Game over',
    });
    await expect(
      await within(dialog).findByText(/You held the middle column/)
    ).toBeVisible();
  },
};

/**
 * J12: the ending is a dialog; Rematch in it starts the next game, and
 * closing it gives back the whole final board with the commands in the bar.
 */
export const RematchFromDialog: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const dialog = await canvas.findByRole('dialog', { name: 'Game over' });
    await userEvent.click(
      await within(dialog).findByTestId('game-session-rematch')
    );
    await expect(args.onChoose).toHaveBeenCalledWith({ operation: 'rematch' });
    await userEvent.click(canvas.getByTestId('game-result-close'));
    await expect(
      canvas.queryByRole('dialog', { name: 'Game over' })
    ).toBeNull();
    await expect(canvas.getByTestId('game-session-rematch')).toBeVisible();
    const showResult = canvas.getByRole('button', { name: 'Show result' });
    await expect(showResult).toBeVisible();
    showResult.focus();
    await userEvent.keyboard('{Enter}');
    const reopened = await canvas.findByRole('dialog', { name: 'Game over' });
    await waitFor(() =>
      expect(reopened.contains(canvasElement.ownerDocument.activeElement)).toBe(
        true
      )
    );
    await userEvent.keyboard('{Escape}');
    await waitFor(() =>
      expect(canvas.getByRole('button', { name: 'Show result' })).toHaveFocus()
    );
  },
};

/** Two people who have played before: under the headline, how all their games stand. */
export const Rivals: Story = {
  args: {
    result: {
      headline: 'You won',
      note: 'You lead jordan_plays 5–3 overall.',
      scoreLabel: null,
      standings: STANDINGS,
    },
  },
};

/** The viewer lost at a scored table: their place, everyone's points, and the same rematch button as the winner. */
export const YouPlacedSecond: Story = {
  args: {
    viewerSide: 'black',
    table: {
      shape: 'strip',
      near: playSeat(seat('black', person('avery'), 'avery')),
      others: [playSeat(seat('white', person('jordan'), 'jordan_plays'))],
    },
    next: next({ canCreate: false }),
    result: {
      headline: 'You lost',
      note: null,
      scoreLabel: 'Points',
      standings: [
        {
          ...STANDINGS[0],
          name: 'jordan_plays',
          holder: person('jordan'),
          you: false,
          score: '26',
        },
        {
          ...STANDINGS[1],
          name: 'avery',
          holder: person('avery'),
          you: true,
          score: '19',
        },
      ],
    },
  },
};

/** A drawn game: everyone shares first place. */
export const Draw: Story = {
  render: (args) => onBoard(DRAWN_MOVES)(args),
  args: {
    status: status({ description: 'Game drawn.', actor: 'none' }),
    record: record(DRAWN_MOVES.map((column) => String(column + 1))),
    result: {
      headline: 'The game was drawn',
      reason: 'The board filled up without four in a row.',
      note: null,
      scoreLabel: null,
      standings: [STANDINGS[0], { ...STANDINGS[1], place: 1 }],
    },
  },
};

/** A watcher reads who won and may go back to the space or review the moves. */
export const WatcherSeesResult: Story = {
  args: {
    viewerSide: null,
    status: status({
      lineup: WATCHED_LINEUP,
      description: 'Red circle wins by four in a row.',
      actor: 'none',
    }),
    table: {
      shape: 'strip',
      near: playSeat(MORGAN),
      others: [playSeat(JORDAN)],
    },
    next: next({ plays: false, canCreate: false, rematch: null }),
    result: {
      headline: 'morgan won',
      note: null,
      scoreLabel: null,
      standings: [
        {
          ...STANDINGS[0],
          name: 'morgan',
          holder: person('morgan'),
          you: false,
        },
        STANDINGS[1],
      ],
    },
  },
};

/** A cancelled game: no result, and the host may set up the next one. */
export const Cancelled: Story = {
  args: {
    phase: 'cancelled',
    record: record(MID_GAME_RECORD),
    status: status({ description: 'Game cancelled.', actor: 'none' }),
    next: next({ reviewable: false }),
    result: null,
  },
};

/** The game is over while the connection is unavailable. */
export const ConnectionNeeded: Story = { args: { connection: 'needed' } };

/** Rematch can still be requested from the result dialog while offline. */
export const RematchOffline: Story = {
  args: { connection: 'needed' },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const dialog = await canvas.findByRole('dialog', { name: 'Game over' });
    const rematch = within(dialog).getByTestId('game-session-rematch');
    await expect(rematch).toBeVisible();
    await userEvent.click(rematch);
    await expect(args.onChoose).toHaveBeenCalledWith({ operation: 'rematch' });
  },
};

const REMATCH_REFUSAL =
  "The rematch didn't reach the space. Check your connection and try again.";

export const RematchRefused: Story = {
  args: { error: REMATCH_REFUSAL },
};

/** J12 recovery: after a refused rematch, Rematch in the dialog tries again. */
export const RematchRetry: Story = {
  args: { error: REMATCH_REFUSAL },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const dialog = await canvas.findByRole('dialog', { name: 'Game over' });
    await expect(
      await within(document.body).findByTestId('game-session-error')
    ).toBeVisible();
    await userEvent.click(within(dialog).getByTestId('game-session-rematch'));
    await expect(args.onChoose).toHaveBeenCalledWith({ operation: 'rematch' });
  },
};

/** Review opens at the starting position and steps through the finished game. */
export const OpenMoves: Story = {
  render: (args) => onReview(WON_MOVES)(args),
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const dialog = await canvas.findByRole('dialog', { name: 'Game over' });
    await userEvent.click(
      await within(dialog).findByTestId('game-session-review-start')
    );
    await expect(args.onSeek).toHaveBeenCalledWith(0);
    await expectReviewControls(canvasElement);
    await expect(
      canvas.getByTestId('game-session-review-first')
    ).toBeDisabled();
    for (const ply of [1, 2]) {
      await userEvent.click(canvas.getByTestId('game-session-review-forward'));
      await expect(
        canvas.getByTestId(`game-session-review-move-${ply}`)
      ).toHaveAttribute('aria-current', 'step');
    }
  },
};

/**
 * A real transition, driven by the browser check of the completion: resigning
 * from the game menu is confirmed over it, the game finishes under the
 * dialog, and dismissing it leaves the result.
 */
export const FinishFromGameMenu: Story = {
  args: { ...PLAYING, result: null },
  render: (args) => {
    const [finished, setFinished] = createSignal(false);
    return (
      <FrameStory
        session={args}
        changes={{
          get phase() {
            return finished() ? 'completed' : 'active';
          },
          get play() {
            return finished() ? FRAME_NO_PLAY : args.play;
          },
          get status() {
            return status({
              description: finished()
                ? 'Yellow diamond wins by resignation.'
                : 'Yellow diamond to move.',
              actor: 'none',
            });
          },
          get table(): FrameTable {
            return {
              shape: 'strip',
              near: playSeat(AVERY),
              others: [playSeat(JORDAN, { deciding: !finished() })],
            };
          },
          get next() {
            return next();
          },
          get result() {
            return finished()
              ? {
                  headline: 'You lost',
                  note: 'You resigned.',
                  scoreLabel: null,
                  standings: [
                    { ...STANDINGS[1], place: 1 },
                    { ...STANDINGS[0], place: 2 },
                  ],
                }
              : null;
          },
          onChoose: async (input) => {
            await args.onChoose(input);
            if (input.operation === 'resign') setFinished(true);
          },
          get board() {
            return (
              <ConnectFourStoryBoard
                moves={OPPONENT_TURN_MOVES}
                interactive={false}
              />
            );
          },
        }}
      />
    );
  },
};

/**
 * A timed game lost on time: the viewer's clock reads 0:00, the headline is
 * theirs to read, and the card says the opponent won by time.
 */
export const LostOnTime: Story = {
  render: (args) => onBoard(MID_GAME_MOVES)(args),
  args: {
    record: record(MID_GAME_RECORD),
    status: status({
      description: 'Yellow diamond wins by time.',
      actor: 'none',
      minutes: 5,
      increment: 3,
    }),
    table: {
      shape: 'strip',
      near: playSeat(
        seat('white', person('avery'), 'avery', {
          value: '0:00',
          active: false,
        })
      ),
      others: [
        playSeat(
          seat('black', person('jordan'), 'jordan_plays', {
            value: '2:41',
            active: false,
          })
        ),
      ],
    },
    result: {
      headline: 'You lost',
      note: null,
      scoreLabel: null,
      standings: [
        { ...STANDINGS[1], place: 1 },
        { ...STANDINGS[0], place: 2 },
      ],
    },
  },
};

/**
 * The opponent stayed away and the viewer claimed the win: the game ends
 * where it stood, won by the opponent staying away.
 */
export const WonOpponentAway: Story = {
  render: (args) => onBoard(MID_GAME_MOVES)(args),
  args: {
    record: record(MID_GAME_RECORD),
    status: status({
      description: 'Red circle wins by opponent staying away.',
      actor: 'none',
    }),
  },
};

/**
 * A four-player game the viewer finished second in: every player's place
 * and score, and a rematch that needs all four.
 */
export const FourPlayerResult: Story = {
  render: (args) => onBoard(MID_GAME_MOVES)(args),
  args: {
    sides: ['white', 'black', 'red', 'blue'],
    record: record(MID_GAME_RECORD),
    status: status({
      lineup:
        'Red circle: avery. Yellow diamond: jordan_plays. Third seat: morgan. Fourth seat: robin.',
      description: 'Yellow diamond wins on points.',
      actor: 'none',
    }),
    table: {
      shape: 'rail',
      near: playSeat(AVERY),
      others: [
        playSeat(JORDAN),
        playSeat(seat('red', person('morgan'), 'morgan')),
        playSeat(seat('blue', person('robin'), 'robin')),
      ],
    },
    next: next({
      canCreate: false,
      rematch: { state: 'offer', by: '', agreed: 0, total: 4 },
    }),
    result: {
      headline: 'You came 2nd',
      note: null,
      scoreLabel: 'Points',
      standings: [
        { ...STANDINGS[1], place: 1, score: '31' },
        { ...STANDINGS[0], place: 2, score: '24' },
        {
          id: 'red',
          place: 3,
          name: 'morgan',
          holder: person('morgan'),
          score: '18',
          you: false,
          testId: 'game-session-standing-red',
          readiness: null,
        },
        {
          id: 'blue',
          place: 4,
          name: 'robin',
          holder: person('robin'),
          score: '9',
          you: false,
          testId: 'game-session-standing-blue',
          readiness: null,
        },
      ],
    },
  },
};

const asked = (
  rematch: Partial<NonNullable<FrameNext['rematch']>>
): FrameNext =>
  next({
    canCreate: false,
    rematch: { state: 'offer', by: '', agreed: 1, total: 2, ...rematch },
  });

/** The viewer asked for a rematch: the button says so, nothing else moved, and there is a way out. */
export const RematchOffered: Story = {
  args: { next: asked({ state: 'offered', by: 'You' }) },
};

/** The opponent asked for a rematch: accept is the one filled command. */
export const RematchToAnswer: Story = {
  args: { next: asked({ state: 'answer', by: 'jordan_plays' }) },
};

/** The opponent declined: the reason is there and the viewer can leave. */
export const RematchDeclined: Story = {
  args: { next: asked({ state: 'declined', by: 'jordan_plays', agreed: 0 }) },
};

/** The opponent left the space: the host can set the table up again for someone else. */
export const RematchOpponentLeft: Story = {
  args: {
    next: next({
      rematch: { state: 'left', by: 'jordan_plays', agreed: 0, total: 2 },
    }),
  },
};

/** Two of four have agreed and the viewer is asked. */
export const FourPlayerRematchToAnswer: Story = {
  ...FourPlayerResult,
  args: {
    ...FourPlayerResult.args,
    next: asked({ state: 'answer', by: 'morgan', agreed: 2, total: 4 }),
  },
};

/** One of four resigned: who did it leads, nobody wins, and the scores say how the table stood. */
export const FourPlayerResigned: Story = {
  ...FourPlayerResult,
  args: {
    ...FourPlayerResult.args,
    status: status({ description: 'Game drawn.', actor: 'none' }),
    result: {
      stopped: true,
      headline: 'morgan resigned',
      reason: 'Nobody wins. This is where the game stood.',
      note: null,
      scoreLabel: 'Points',
      standings: (FourPlayerResult.args?.result?.standings ?? []).map((row) =>
        row.id === 'red'
          ? { ...row, readiness: { label: 'Resigned', ready: false } }
          : row
      ),
    },
  },
};

/** A tournament game: what it earned, and one press back to the standings. */
export const TournamentGame: Story = {
  args: {
    next: next({ standings: () => {} }),
    result: {
      headline: 'You won',
      note: 'You earned 3 points. You are 2nd with 7 points.',
      scoreLabel: null,
      standings: STANDINGS,
    },
  },
  play: async ({ canvasElement }) => {
    const dialog = await within(canvasElement).findByRole('dialog', {
      name: 'Game over',
    });
    await expect(
      within(dialog).getByTestId('game-session-standings')
    ).toBeVisible();
    await expect(
      within(dialog).queryByTestId('game-session-rematch')
    ).toBeNull();
  },
};

/** A solo bot rematch keeps the board in place from the final move to a fresh game. */
export const PlayAgain: Story = {
  args: {
    ...BotOpponent.args,
    next: next({ rematch: { state: 'offer', by: '', agreed: 0, total: 1 } }),
  },
  render: playAgainStory,
};
