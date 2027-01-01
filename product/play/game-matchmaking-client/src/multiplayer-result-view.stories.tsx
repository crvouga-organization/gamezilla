import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Status } from '@platform/ui-semantic-client/semantic-status';
import { EVERYONE_LEFT } from '@product/game-matchmaking-shared/match-presence';
import {
  AVERY,
  JORDAN,
  MORGAN,
} from '@product/spaces-client/spaces-story.example';
import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { MatchmakingScreenView } from './matchmaking-screen-view';
import {
  renderStory,
  STORY_FINISHED_GAME,
  STORY_PARAMETERS,
  StoryAvatar,
  storyArgs,
} from './matchmaking-screen-view.example';
import { heartsMatch, LiveMatch } from './multiplayer-match.example';
import { HEARTS_FINISHED } from './multiplayer-match-games.example';
import type { MultiplayerResultShown } from './multiplayer-result-card';

function caption(reason: string, change: number) {
  return {
    caption: reason,
    rating: (
      <Status
        subject="fact"
        meaning={
          change > 0 ? 'success' : change < 0 ? 'destructive' : 'neutral'
        }
        label={
          change === 0
            ? 'Rating unchanged'
            : `Rating ${change > 0 ? '+' : ''}${change}`
        }
      />
    ),
  };
}

const RATED_GAME = { ...STORY_FINISHED_GAME, stakes: 'rated' } as const;

function duel(
  own: string,
  theirs: string,
  change: number
): MultiplayerResultShown['players'] {
  return [
    {
      id: 'white',
      name: 'River',
      avatar: <StoryAvatar who="alice" purpose="result" />,
      score: own,
      winner: own === '1',
      detail: <Narrative purpose="metadata">{1500 + change}</Narrative>,
    },
    {
      id: 'black',
      name: 'Bob',
      avatar: <StoryAvatar who="bob" purpose="result" />,
      score: theirs,
      winner: theirs === '1',
      detail: <Narrative purpose="metadata">{1487 - change}</Narrative>,
    },
  ];
}

const won = (): MultiplayerResultShown => ({
  players: duel('1', '0', 8),
  verdict: 'won',
  title: 'You won',
  ...caption('By resignation.', 8),
});

const meta = {
  id: 'screens-matchmaking-result',
  title: 'Screens/Space/Matchmaking/Result',
  component: MatchmakingScreenView,
  tags: ['autodocs'],
  parameters: STORY_PARAMETERS,
  render: (args) => renderStory({ result: won() })(args),
  args: {
    ...storyArgs(),
    stage: 'finished',
    game: RATED_GAME,
  },
} satisfies Meta<typeof MatchmakingScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The game is over: the result card over the final board, a rematch or a new opponent under it. */
export const AfterTheGame: Story = {};

/** A rematch offered to the person is the one filled command. */
export const RematchOffered: Story = {
  render: (args) =>
    renderStory({
      result: {
        verdict: 'lost',
        players: duel('0', '1', -8),
        title: 'You lost',
        ...caption('By resignation. Bob offered you a rematch.', -8),
      },
    })(args),
  args: { game: { ...RATED_GAME, rematch: 'answer' } },
};

/** A drawn game says so, in its own tone. */
export const Drawn: Story = {
  render: (args) =>
    renderStory({
      result: {
        verdict: 'drawn',
        players: duel('½', '½', 0),
        title: 'The game was drawn',
        ...caption('Drawn by agreement.', 0),
      },
    })(args),
};

/**
 * An aborted game has no result to rematch and no record to keep: aborted
 * on a missed first move, its board is empty and it has nothing to review.
 */
export const Aborted: Story = {
  render: (args) =>
    renderStory({
      shown: 0,
      result: {
        verdict: 'aborted',
        title: 'The game was aborted',
        caption: "The first move wasn't made in time.",
      },
    })(args),
  args: {
    game: {
      ...STORY_FINISHED_GAME,
      rematch: 'none',
      record: null,
      moves: { moves: [], shownPly: 0, reviewing: null, heading: 'Column' },
    },
  },
};

/** A watcher reads the result and may step through the moves. */
export const Watching: Story = {
  render: (args) =>
    renderStory({
      watching: true,
      result: {
        verdict: 'observed',
        title: 'River won',
        caption: 'By resignation.',
      },
    })(args),
  args: {
    game: { ...STORY_FINISHED_GAME, rematch: 'none', newOpponent: false },
  },
};

/** A rematch offered by this person waits calmly for the opponent's answer. */
export const RematchRequested: Story = {
  args: { game: { ...RATED_GAME, rematch: 'offered' } },
};

function tableResult(over: Parameters<typeof heartsMatch>[0]): Story {
  const game = heartsMatch({
    fen: HEARTS_FINISHED,
    outcome: 'red',
    reason: 'target score',
    turn: '',
    ...over,
  });
  return {
    args: { title: 'Hearts' },
    render: (args) => (
      <LiveMatch game={game} me={AVERY.id} online={args.online} />
    ),
  };
}

/** A bigger game finds new players and shows rematch agreement progress. */
export const ManyPlayers: Story = tableResult({
  rematch_offer_by: AVERY.id,
  rematch_votes: JSON.stringify([AVERY.id, JORDAN.id]),
});

/** Two opponents agreed. The viewer can answer or report without joining another queue. */
export const ManyPlayersToAnswer: Story = {
  ...tableResult({
    rematch_offer_by: JORDAN.id,
    rematch_votes: JSON.stringify([JORDAN.id, MORGAN.id]),
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const dialog = within(
      await canvas.findByRole('dialog', { name: 'Game over' })
    );
    await expect(
      dialog.getByTestId('multiplayer-accept-rematch')
    ).toHaveTextContent('2/4');
    await expect(
      dialog.getByTestId('multiplayer-decline-rematch')
    ).toBeEnabled();
    await expect(dialog.getByTestId('multiplayer-report')).toBeEnabled();
    await expect(canvas.queryByTestId('multiplayer-new-opponent')).toBeNull();
  },
};

/** Offline: a rematch waits for the connection. */
export const Offline: Story = {
  args: { online: false },
  play: async ({ canvasElement }) => {
    const dialog = await within(canvasElement).findByRole('dialog', {
      name: 'Game over',
    });
    const result = within(dialog);
    for (const id of [
      'multiplayer-new-opponent',
      'multiplayer-offer-rematch',
      'multiplayer-report',
    ]) {
      const button = result.getByTestId(id);
      await expect(button).toBeDisabled();
      await expect(button).toHaveAccessibleDescription(
        'Reconnect to use this action.'
      );
    }
    await expect(result.getByTestId('multiplayer-open-moves')).toBeEnabled();
  },
};

/** A new search was refused: finish the other game first. */
export const CommandRefused: Story = {
  args: { error: 'Multiplayer game could not accept that command.' },
};

export const OpenMoves: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const dialog = await canvas.findByRole('dialog', { name: 'Game over' });
    await userEvent.click(
      await within(dialog).findByTestId('multiplayer-open-moves')
    );
    await userEvent.click(await canvas.findByTestId('multiplayer-open-record'));
    const page = within(canvasElement.ownerDocument.body);
    const copy = await page.findByTestId('multiplayer-copy-game-record');
    await userEvent.click(copy);
    await expect(args.commands.copy).toHaveBeenCalledWith(
      STORY_FINISHED_GAME.record?.record
    );
    await userEvent.click(
      await page.findByTestId('multiplayer-open-record-close')
    );
    await expect(await canvas.findByTestId('game-session-board')).toBeVisible();
    await expect(
      await canvas.findByRole('button', { name: 'Back one move' })
    ).toBeVisible();
  },
};

/** Seeking a new opponent is the result's one filled command. */
export const NewOpponent: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const dialog = await canvas.findByRole('dialog', { name: 'Game over' });
    await userEvent.click(
      await within(dialog).findByTestId('multiplayer-new-opponent')
    );
    await expect(args.commands.newOpponent).toHaveBeenCalled();
  },
};

/** The person lost on time: the result, the rating it cost, and a rematch to offer. */
export const LostOnTime: Story = {
  render: (args) =>
    renderStory({
      result: {
        verdict: 'lost',
        players: duel('0', '1', -9),
        title: 'You lost',
        ...caption('Red ran out of time.', -9),
      },
    })(args),
};

/** A casual game says its result left the rating alone. */
export const Casual: Story = {
  render: (args) =>
    renderStory({
      result: {
        verdict: 'won',
        players: duel('1', '0', 0),
        title: 'You won',
        caption: 'By resignation.',
        rating: (
          <Status
            subject="result"
            meaning="neutral"
            label="Casual game, rating unchanged"
          />
        ),
      },
    })(args),
  args: { game: { ...STORY_FINISHED_GAME, stakes: 'casual' } },
};

/** The win of a person who waited a minute for somebody who left. */
export const WonByStaying: Story = {
  render: (args) =>
    renderStory({
      result: { ...won(), ...caption('The other player stayed away.', 8) },
    })(args),
};

/** The others finished the game; leaving it counts as a loss. */
export const LeftBeforeTheEnd: Story = tableResult({
  stand_ins: 'white',
});

/** The last person at the table wins when everybody else left. */
export const EveryoneElseLeft: Story = tableResult({
  outcome: 'white',
  reason: EVERYONE_LEFT,
  stand_ins: 'black,red,blue',
});
