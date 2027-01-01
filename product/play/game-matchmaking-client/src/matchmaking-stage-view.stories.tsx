import { StoryStoppedClock } from '@product/game-session-client/story-stopped-clock.example';
import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { MatchmakingScreenView } from './matchmaking-screen-view';
import {
  renderStory,
  STORY_GAME,
  STORY_PARAMETERS,
  storyAbsence,
  storyArgs,
  storyMoves,
} from './matchmaking-screen-view.example';
import { MultiplayerCommandsView } from './multiplayer-commands-view';

const meta = {
  id: 'screens-matchmaking-stage',
  title: 'Screens/Space/Matchmaking/Stage',
  component: MatchmakingScreenView,
  tags: ['autodocs'],
  parameters: STORY_PARAMETERS,
  render: (args) =>
    renderStory({ announcement: { title: 'Your turn.' } })(args),
  args: {
    ...storyArgs(),
    stage: 'playing',
    game: STORY_GAME,
  },
} satisfies Meta<typeof MatchmakingScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Matched: the seats, the board, whose turn it is, and one way to the game's commands. */
export const Matched: Story = {};

/**
 * A long name beside the turn and the side played: the name is cut short on
 * its one line, the seat keeps its height and the board its full width.
 */
export const LongName: Story = {
  render: (args) =>
    renderStory({
      ownName: 'XenaciousPuffin162',
      announcement: { title: 'Your turn.' },
    })(args),
};

const DRAW_TO_ANSWER = {
  title: 'Bob offered you a draw. 1/2 agreed. Your move declines.',
  answer: true,
};

/** An offer leaves both answers and the game menu under the live board. */
export const DrawOffered: Story = {
  render: (args) => renderStory({ announcement: DRAW_TO_ANSWER })(args),
  args: { game: { ...STORY_GAME, draw: 'answer' } },
};

/** Before the first move there are no moves to list. */
export const NoMovesYet: Story = {
  render: (args) =>
    renderStory({ shown: 0, announcement: { title: 'Your turn.' } })(args),
  args: { game: { ...STORY_GAME, leave: 'abort', moves: storyMoves(0, []) } },
};

export const Versus: Story = {
  args: NoMovesYet.args ?? {},
  render: (args) =>
    renderStory({
      shown: 0,
      reveal: true,
      announcement: { title: 'Your turn.' },
    })(args),
};

/** A game without turns has no move list, no board to flip and no one's turn. */
export const WithoutTurns: Story = {
  render: (args) =>
    renderStory({ announcement: { title: 'Game in progress.' } })(args),
  args: { title: 'Pong', game: { ...STORY_GAME, flip: null, moves: null } },
};

/** A watcher has nothing to resign or offer; the moves stay one press away. */
export const Watching: Story = {
  render: (args) =>
    renderStory({
      watching: true,
      announcement: { title: "You're watching. River to move." },
    })(args),
  args: { game: { ...STORY_GAME, leave: null, draw: 'none' } },
};

/** Offline: commands wait for the connection; an accepted game stays here. */
export const Offline: Story = {
  args: { online: false },
  render: (args) =>
    renderStory({
      offline: true,
      announcement: { title: "Your move, once you're back online." },
    })(args),
};

/** A handoff while confirming a resignation keeps cancellation available. */
export const HandoffDuringResignation: Story = {
  args: { devicePending: true, confirming: 'resign' },
  play: async ({ canvasElement }) => {
    const dialog = within(
      await within(canvasElement.ownerDocument.body).findByRole('dialog')
    );
    await expect(dialog.getByTestId('multiplayer-confirm')).toBeDisabled();
    await expect(dialog.getByTestId('multiplayer-cancel')).toBeEnabled();
  },
};

/** A move was refused: the reason sits on the board. */
export const CommandRefused: Story = {
  args: { error: 'Multiplayer game could not accept that command.' },
};

/** Choosing a move opens the moves on the position after it. */
export const OpenMove: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByTestId('board-moves'));
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(await page.findByTestId('multiplayer-move-2'));
    await expect(args.commands.chooseMove).toHaveBeenCalledWith(2);
    await expect(await canvas.findByTestId('game-session-board')).toBeVisible();
    await expect(
      await canvas.findByTestId('multiplayer-move-2')
    ).toHaveAttribute('aria-current', 'step');
    await expect(
      await canvas.findByTestId('multiplayer-review-back')
    ).toBeVisible();
  },
};

/** Offering a draw and resigning are one press from the board. */
export const OfferDrawNow: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByTestId('multiplayer-offer-draw'));
    await expect(args.commands.offerDraw).toHaveBeenCalled();
    await userEvent.click(await canvas.findByTestId('multiplayer-resign'));
    await expect(args.commands.ask).toHaveBeenCalledWith('resign');
  },
};

export const ReviewMoves: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByTestId('board-moves'));
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(await page.findByTestId('multiplayer-all-moves'));
    await expect(
      await canvas.findByTestId('multiplayer-review-back')
    ).toBeVisible();
  },
};

/** Matched, while the person's dealt cards or placed fleet are still arriving. */
export const OpeningTheBoard: Story = { args: { boardPending: true } };

/** The opponent's turn: their seat is the live one and the board waits. */
export const OpponentsTurn: Story = {
  render: (args) =>
    renderStory({
      announcement: { title: "Your opponent's turn.", actor: 'opponent' },
    })(args),
};

/** The person offered a draw: the offer is held in the bar, waiting for an answer. */
export const DrawOfferSent: Story = {
  render: (args) =>
    renderStory({
      announcement: {
        title: "Your opponent's turn.",
        detail: 'You offered a draw. 1/2 agreed.',
        actor: 'opponent',
      },
    })(args),
  args: { game: { ...STORY_GAME, draw: 'offered' } },
};

/** At a bigger table a draw needs everyone: the bar counts who has agreed. */
export const DrawVotes: Story = {
  render: (args) =>
    renderStory({
      announcement: {
        title: "Bob's turn.",
        detail: 'You offered a draw. 2/4 agreed.',
        actor: 'opponent',
      },
    })(args),
  args: {
    title: 'Hearts',
    game: {
      ...STORY_GAME,
      players: 4,
      draw: 'offered',
      drawVotes: { agreed: 2, total: 4 },
    },
  },
};

/** The person's clock is nearly used up: it turns red and the turn line warns. */
export const ClockLow: Story = {
  render: (args) =>
    renderStory({
      lowClock: true,
      announcement: { title: 'Your turn.' },
    })(args),
};

/** The opponent lost their connection: the clocks pause until they return. */
export const OpponentDisconnected: Story = {
  render: (args) =>
    renderStory({
      announcement: {
        title: "Multiplayer clocks are paused. Your opponent's turn.",
        actor: 'opponent',
      },
    })(args),
};

/** A casual game says beside its clock that no rating is at stake. */
export const Casual: Story = {
  args: { game: { ...STORY_GAME, stakes: 'casual' } },
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByTestId('multiplayer-stakes-shown')
    ).toHaveTextContent('Casual');
  },
};

const THEIR_TURN = {
  announcement: { title: "Bob's turn.", actor: 'opponent' },
} as const;

/** The opponent is gone: the turn line says so and counts down to a claim. */
export const OpponentAway: Story = {
  render: (args) => renderStory(THEIR_TURN)(args),
  args: { game: { ...STORY_GAME, absence: storyAbsence() } },
};

/** The wait is over: the win may be claimed; waiting is doing nothing. */
export const ClaimTheWin: Story = {
  render: (args) => renderStory(THEIR_TURN)(args),
  args: {
    game: { ...STORY_GAME, absence: storyAbsence({ due: true, deadline: 0 }) },
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByTestId('multiplayer-claim-win'));
    await expect(args.commands.claimWin).toHaveBeenCalled();
    await expect(canvas.queryByTestId('multiplayer-offer-draw')).toBeNull();
  },
};

/** A draw instead of the win ends the game too, so it asks first. */
export const ClaimADraw: Story = {
  render: (args) => renderStory(THEIR_TURN)(args),
  args: {
    game: { ...STORY_GAME, absence: storyAbsence({ due: true, deadline: 0 }) },
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByTestId('multiplayer-claim-draw'));
    await expect(args.commands.ask).toHaveBeenCalledWith('claim-draw');
  },
};

/** A side that can no longer win is only offered a draw. */
export const OnlyADrawToClaim: Story = {
  render: (args) => renderStory(THEIR_TURN)(args),
  args: {
    game: {
      ...STORY_GAME,
      absence: storyAbsence({ brings: 'draw', due: true, deadline: 0 }),
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByTestId('multiplayer-claim-draw');
    await expect(canvas.queryByTestId('multiplayer-claim-win')).toBeNull();
  },
};

/** This device dropped: how long the person has to return is counted down. */
export const YouAreAway: Story = {
  render: (args) => (
    <StoryStoppedClock>
      {renderStory({ announcement: { title: 'Your turn.' } })(args)}
    </StoryStoppedClock>
  ),
  args: {
    online: false,
    game: { ...STORY_GAME, absence: storyAbsence({ who: 'viewer' }) },
  },
};

/** A computer player holds the person's side: they may take it back. */
export const SideTaken: Story = {
  render: (args) =>
    renderStory({
      announcement: {
        title: 'A computer player has your side.',
        actor: 'opponent',
      },
    })(args),
  args: {
    title: 'Hearts',
    game: {
      ...STORY_GAME,
      players: 4,
      leave: null,
      draw: 'none',
      seat: 'left',
    },
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByTestId('multiplayer-take-seat-back')
    );
    await expect(args.commands.takeSeatBack).toHaveBeenCalled();
  },
};

/** Resigning from a game the others play on says what happens to the side. */
export const HandOver: Story = {
  args: {
    title: 'Hearts',
    confirming: 'resign',
    manyPlayers: true,
    game: { ...STORY_GAME, players: 4, draw: 'none', seat: 'kept' },
  },
  play: async ({ canvasElement }) => {
    const dialog = within(
      await within(canvasElement.ownerDocument.body).findByRole('dialog')
    );
    await expect(
      dialog.getByText(/a computer player takes your side/)
    ).toBeVisible();
  },
};

/** The game menu a phone too narrow for every command opens while a draw waits for an answer. */
export const NarrowPhoneMenu: Story = {
  render: (args) => (
    <>
      {renderStory({ announcement: DRAW_TO_ANSWER })(args)}
      <MultiplayerCommandsView
        stage="playing"
        game={{ ...STORY_GAME, draw: 'answer', flip: { flipped: false } }}
        commands={args.commands}
        onMoves={args.onLeave}
        onClose={args.onLeave}
        canCommand={args.online}
      />
    </>
  ),
  args: {
    game: { ...STORY_GAME, draw: 'answer', flip: { flipped: false } },
  },
  play: async ({ args, canvasElement }) => {
    const menu = within(
      await within(canvasElement.ownerDocument.body).findByRole('dialog')
    );
    await expect(menu.getByTestId('multiplayer-flip-board')).toBeVisible();
    await expect(menu.getByTestId('multiplayer-open-moves')).toBeVisible();
    await userEvent.click(menu.getByTestId('multiplayer-resign'));
    await expect(args.commands.ask).toHaveBeenCalledWith('resign');
  },
};
