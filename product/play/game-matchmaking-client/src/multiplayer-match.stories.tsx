import { TURN_GRACE_MS } from '@product/game-matchmaking-shared/match-turn-limit';
import { FLEET_STORY } from '@product/game-session-client/game-session-setup-board.example';
import {
  AVERY,
  CASEY,
  JORDAN,
  MORGAN,
  PLAYBOT,
} from '@product/spaces-client/spaces-story.example';
import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { MatchmakingScreenView } from './matchmaking-screen-view';
import {
  finishedMatch,
  heartsMatch,
  LiveMatch,
  type LiveMatchArgs,
  MID_GAME,
  matchAfter,
  STORY_NOW,
  setupMatch,
} from './multiplayer-match.example';
import { HEARTS_FINISHED } from './multiplayer-match-games.example';

const meta = {
  id: 'screens-matchmaking-live-match',
  title: 'Screens/Space/Matchmaking/Live match',
  component: MatchmakingScreenView,
  render: (args) => (
    <LiveMatch
      game={args.game}
      me={args.me}
      online={args.online}
      reactions={args.reactions}
    />
  ),
  tags: ['autodocs'],
  parameters: {
    appRouter: true,
    controls: { exclude: ['game', 'me', 'online'] },
  },
  args: { game: matchAfter(MID_GAME), me: AVERY.id, online: true },
} satisfies Meta<LiveMatchArgs>;
export default meta;
type Story = StoryObj<Omit<typeof meta, 'component'>>;

const DAY = 24 * 60 * 60_000;

/** Mid-game on the person's turn: both seats, ratings, clocks and the board. */
export const YourTurn: Story = {
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByTestId('multiplayer-announcement')
    ).toHaveTextContent('Your turn.');
  },
};

/** Just matched: the first move has half a minute, counted down. */
export const FirstMove: Story = { args: { game: matchAfter([]) } };

/** Nine seconds left on the person's own clock. */
export const LowOnTime: Story = {
  args: { game: matchAfter(MID_GAME, { white_ms: 9_000 }) },
};

/** A daily game gives days for each move, not minutes. */
export const DailyGame: Story = {
  args: {
    game: matchAfter(MID_GAME, {
      time_control: '3d',
      white_ms: 2.4 * DAY,
      black_ms: 3 * DAY,
    }),
  },
};

/** The opponent lost their connection: the clocks stop until they return. */
export const ClocksPaused: Story = {
  args: { game: matchAfter(MID_GAME, { paused_at_ms: STORY_NOW }) },
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByTestId('multiplayer-paused')
    ).toBeVisible();
  },
};

/** The opponent offers a draw and waits for the answer. */
export const DrawOffered: Story = {
  args: { game: matchAfter(MID_GAME, { draw_offer_by: JORDAN.id }) },
};

/** Jordan proposed the draw, Morgan agreed and two seats can still answer. */
export const FourPlayerDrawOffered: Story = {
  args: {
    game: heartsMatch({
      draw_offer_by: JORDAN.id,
      draw_votes: JSON.stringify([JORDAN.id, MORGAN.id]),
    }),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByTestId('multiplayer-announcement')
    ).toHaveTextContent(/jordan_plays.*2\/4 agreed/);
    await expect(canvas.getByTestId('multiplayer-accept-draw')).toBeEnabled();
    await expect(canvas.getByTestId('multiplayer-decline-draw')).toBeEnabled();
    await expect(canvas.queryByTestId('multiplayer-resign')).toBeNull();
  },
};

/** Matched with a bot, which its seat says. */
export const AgainstABot: Story = {
  args: { game: matchAfter(MID_GAME, { black_id: PLAYBOT.id }) },
};

/** This device lost its connection: the person's own seat says so. */
export const Offline: Story = { args: { online: false } };

/** Someone else's match, watched: both names, no commands. */
export const Watching: Story = { args: { me: CASEY.id } };

export const WatchingEarlierPosition: Story = {
  args: { me: CASEY.id },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByTestId('board-moves'));
    await userEvent.click(await canvas.findByTestId('multiplayer-move-2'));
    await expect(
      canvas.getByTestId('multiplayer-moves-close')
    ).toHaveTextContent('Back to live');
    await expect(canvas.getByTestId('multiplayer-reviewing')).toHaveTextContent(
      '4 moves behind'
    );
    await expect(canvas.getByTestId('multiplayer-game')).toHaveAttribute(
      'data-can-move',
      'false'
    );
  },
};

/** The host dropped off and the board is locked: the space's bar still opens the moves. */
export const WatchingHostOffline: Story = {
  args: { me: CASEY.id },
  globals: { spaceViewpoint: 'guestHostOffline' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByTestId('space-board-moves'));
    await userEvent.click(await canvas.findByTestId('multiplayer-move-2'));
    await expect(await canvas.findByTestId('multiplayer-game')).toHaveAttribute(
      'data-shown-position',
      matchAfter(MID_GAME.slice(0, 2)).fen
    );
    await userEvent.click(canvas.getByTestId('multiplayer-moves-close'));
    await expect(await canvas.findByTestId('space-board-moves')).toBeEnabled();
  },
};

/** The board turned around: the opponent's seat comes first. */
export const BoardFlipped: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const flip = await canvas.findByTestId('multiplayer-flip-board');
    await userEvent.click(flip);
    await expect(flip).toHaveAttribute('aria-pressed', 'true');
    await expect(canvas.getByTestId('multiplayer-seat-near')).toHaveTextContent(
      'jordan_plays'
    );
  },
};

/** An earlier position from the moves, with the way back to the live one. */
export const EarlierPosition: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByTestId('board-moves'));
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(await page.findByTestId('multiplayer-move-2'));
    await expect(
      await canvas.findByTestId('multiplayer-reviewing')
    ).toHaveTextContent('After 1... Column 4');
    const game = await canvas.findByTestId('multiplayer-game');
    await expect(game).toHaveAttribute(
      'data-shown-position',
      matchAfter(MID_GAME.slice(0, 2)).fen
    );
    await expect(game).toHaveAttribute('data-can-move', 'false');
    await expect(
      await canvas.findByTestId('multiplayer-announcement')
    ).toHaveTextContent('Your turn.');
    await expect(
      canvas.getByTestId('multiplayer-return-to-current')
    ).toBeEnabled();
  },
};

/** Four in a row: the win, both scores and the rating it earned. */
export const Won: Story = {
  args: {
    game: finishedMatch('white', 'four in a row', {
      ...matchAfter([3, 2, 3, 2, 4, 2, 3, 0, 3]),
      white_rating_diff: 8,
      black_rating_diff: -8,
    }),
  },
};

/** The clock ran out: the loss, whose clock it was and what it cost. */
export const LostOnTime: Story = {
  args: {
    game: finishedMatch('black', 'timeout', {
      white_ms: 0,
      white_rating_diff: -9,
      black_rating_diff: 9,
    }),
  },
};

/** A draw by agreement that left the rating where it was. */
export const Drawn: Story = {
  args: {
    game: finishedMatch('draw', 'agreement', {
      white_rating_diff: 0,
      black_rating_diff: 0,
    }),
  },
};

/** Nobody moved in time: the game was stopped, with no scores or rating. */
export const Aborted: Story = {
  args: {
    game: finishedMatch('aborted', 'first move missed', matchAfter([])),
  },
};

/** The opponent asks for a rematch from the finished game. */
export const RematchOffered: Story = {
  args: {
    game: finishedMatch('black', 'resignation', {
      rematch_offer_by: JORDAN.id,
      white_rating_diff: -8,
      black_rating_diff: 8,
    }),
  },
};

/** A watched match that ended: who won, in place of "you". */
export const WatchedToTheEnd: Story = {
  args: { game: finishedMatch('white', 'resignation'), me: CASEY.id },
};

/** A watched match that ended level: nobody won. */
export const WatchedToADraw: Story = {
  args: { game: finishedMatch('draw', 'agreement'), me: CASEY.id },
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByTestId('multiplayer-announcement')
    ).toHaveTextContent('The multiplayer game was drawn.');
  },
};

/** Four people at one table: every seat with its points and cards. */
export const FourPlayers: Story = { args: { game: heartsMatch() } };

/** Eight seconds left to play a card before a computer player takes the seat. */
export const LowOnTurnTime: Story = {
  args: {
    game: heartsMatch({
      turn: AVERY.id,
      turn_due_ms: STORY_NOW + 8_000 + TURN_GRACE_MS,
      turn_due_revision: 40,
    }),
  },
};

/** Someone left: a computer player plays their cards, and their seat says so. */
export const ComputerTookASeat: Story = {
  args: { game: heartsMatch({ stand_ins: 'red' }) },
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByTestId('multiplayer-seat-red-stand-in')
    ).toHaveTextContent('Stand-in bot');
  },
};

/** A four-player game that someone else won: the winner by name. */
export const FourPlayersFinished: Story = {
  args: {
    game: heartsMatch({
      fen: HEARTS_FINISHED,
      outcome: 'red',
      reason: 'target score',
      turn: '',
    }),
  },
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByTestId('multiplayer-announcement')
    ).toHaveTextContent('won the multiplayer game.');
  },
};

/** Watching a four-player table: whose turn it is, and no commands. */
export const WatchingFourPlayers: Story = {
  args: { game: heartsMatch(), me: CASEY.id },
};

/** The person's fleet is not placed yet; the opponent is already ready. */
export const PlacingYourFleet: Story = {
  parameters: FLEET_STORY.parameters,
  args: { game: setupMatch('black') },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByTestId('multiplayer-setup-choose')
    ).toBeDisabled();
    await userEvent.click(canvas.getByTestId('multiplayer-setup-random'));
    await expect(
      await canvas.findByTestId('multiplayer-setup-status')
    ).toHaveTextContent('Your private setup is complete.');
  },
};

/** The person's fleet is chosen; the opponent is still placing theirs. */
export const FleetReady: Story = {
  parameters: FLEET_STORY.parameters,
  args: { game: setupMatch('white') },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByLabelText('F5: Destroyer')).toHaveAttribute(
      'aria-disabled',
      'true'
    );
    await expect(canvas.queryByTestId('multiplayer-setup-choose')).toBeNull();
  },
};

/** Watching two fleets being placed: who is ready, never where. */
export const WatchingFleetsPlaced: Story = {
  parameters: FLEET_STORY.parameters,
  args: { game: setupMatch('white'), me: CASEY.id },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const board = await canvas.findByLabelText('Fleet positions hidden');
    await expect(within(board).getAllByLabelText(/open water/)).toHaveLength(
      100
    );
    await expect(canvas.queryByTestId('multiplayer-setup')).toBeNull();
  },
};

export const QuickReactions: Story = {
  args: { reactions: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByTestId('match-react'));
    await expect(
      await within(canvasElement.ownerDocument.body).findByTestId(
        'react-thanks'
      )
    ).toBeEnabled();
  },
};
export const QuietResult: Story = {
  args: { reactions: true, game: finishedMatch('white', 'resignation') },
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(await body.findByTestId('match-mute'));
    await expect(body.getByTestId('match-mute')).toHaveAccessibleName(
      'Unmute reactions'
    );
  },
};
