import type { GameSide } from '@platform/turn-game-shared/game-rules';
import { Region } from '@platform/ui-semantic-client/semantic-section';
import {
  BOARD_CONTROLS_EXCLUDE,
  boardArgs,
  GameFrameOptions,
  type GameTableStory,
} from '@product/game-session-client/game-frame-table.example';
import { heartsBots } from '@product/hearts-shared/hearts-bot';
import {
  type Card,
  RANKS,
  SUITS,
  writeCards,
} from '@product/hearts-shared/hearts-cards';
import { writeHidden } from '@product/hearts-shared/hearts-hidden';
import {
  encodeHearts,
  INITIAL_HEARTS,
} from '@product/hearts-shared/hearts-position';
import { heartsHands, heartsRules } from '@product/hearts-shared/hearts-rules';
import { createSignal } from 'solid-js';
import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { HeartsBoard } from './hearts-board';
import { DEAL, heldBy, playing, seatToMove } from './hearts-deal.example';
import { heartsFrame } from './hearts-frame';
import { withPreferences } from './hearts-saved-preferences';
import { renderHeartsTable } from './hearts-table.example';

const SOUTH_HAND = writeCards(heldBy(DEAL.hands, 0));

const meta = {
  id: 'screens-games-hearts-variants',
  title: 'Screens/Space/Boards/Hearts/Variants',
  component: HeartsBoard,
  tags: ['autodocs'],
  render: (args, context) => renderHeartsTable(args, context),
  parameters: {
    appRouter: true,
    controls: { exclude: [...BOARD_CONTROLS_EXCLUDE] },
  },
  args: boardArgs(encodeHearts(INITIAL_HEARTS), {
    interactive: true,
    hand: SOUTH_HAND,
  }),
} satisfies Meta<typeof HeartsBoard>;
export default meta;
type Story = StoryObj<typeof meta>;

function besideCompanion(
  message: string,
  turn: { turn?: GameSide } = {}
): GameTableStory {
  return {
    mode: 'vs-bot',
    ...turn,
    companion: {
      line: { message, mood: 'calm' },
      canHint: true,
      onHint: () => undefined,
    },
  };
}

/** Against bots, before the first trick: the companion speaks above the table and all thirteen cards. */
export const CompanionWhilePassing: Story = {
  args: { committed: ['black', 'red', 'blue'] },
  parameters: {
    table: besideCompanion('Passing left. Can you pass away a whole suit?'),
  },
};

const FIRST_DEAL = { deal: 1, scores: [0, 0, 0, 0], last: null } as const;
const FIRST_TRICK = playing(3);
const LAST_TO_PLAY = seatToMove(FIRST_TRICK);

/** Against bots, last to play in the first trick: the companion, the trick and thirteen cards at once. */
export const CompanionWhilePlaying: Story = {
  args: {
    position: encodeHearts(FIRST_TRICK.position),
    orientation: LAST_TO_PLAY.side,
    hand: LAST_TO_PLAY.hand,
  },
  parameters: {
    table: besideCompanion(
      'You play last and no points are down. A high club is safe to use up.',
      { turn: LAST_TO_PLAY.side }
    ),
  },
};

const FIRST_CARD = playing(0);

/** Against bots, cards passed: the table already has the shape it keeps when play begins. */
export const CompanionAfterPassing: Story = {
  args: {
    interactive: false,
    commitment: writeCards(heldBy(DEAL.hands, 0).slice(0, 3)),
    committed: ['white', 'black', 'red'],
  },
  parameters: {
    table: besideCompanion('Passing left. Can you pass away a whole suit?'),
  },
};

/** Against bots, before the first card: nothing on the table has moved since the pass. */
export const CompanionBeforeFirstCard: Story = {
  args: {
    position: encodeHearts({ ...FIRST_CARD.position, ...FIRST_DEAL }),
    interactive: false,
  },
  parameters: {
    table: besideCompanion('Let’s see how they answer.', {
      turn: seatToMove(FIRST_CARD).side,
    }),
  },
};

/** Against bots, first trick without a club: the longest reason fits under the hand without moving it. */
export const CompanionWithoutClubs: Story = {
  args: {
    position: encodeHearts({ ...FIRST_TRICK.position, ...FIRST_DEAL }),
    orientation: LAST_TO_PLAY.side,
    hand: '2D3D4D7DJDKD5S8SQS4H6H9HKH',
  },
  parameters: {
    table: besideCompanion('You have no clubs, so this trick can’t be yours.', {
      turn: LAST_TO_PLAY.side,
    }),
  },
};

export const HouseRules: Story = {
  args: {
    position: encodeHearts({
      ...INITIAL_HEARTS,
      phase: 'play',
      lead: 0,
      rules: {
        format: 'quick',
        passing: 'none',
        moon: 'choice',
        jackOfDiamonds: true,
        shootTheSun: true,
        breaking: 'open',
        rotateLead: true,
      },
    }),
    hand: '3C6CAC2D7DJDKD2SQSAS4H5HKH',
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByTestId('game-session-board-card-4H')
    ).toHaveAccessibleDescription(
      'Hearts are not broken yet. Lead another suit.'
    );
    await expect(
      canvas.getByTestId('game-session-board-card-QS')
    ).not.toHaveAttribute('aria-disabled', 'true');
  },
};

function sweepPosition(sun: boolean): string {
  return encodeHearts({
    ...INITIAL_HEARTS,
    phase: 'moon',
    lead: 0,
    rules: {
      format: 'single',
      passing: 'none',
      moon: 'choice',
      jackOfDiamonds: false,
      shootTheSun: sun,
      breaking: 'open',
    },
    plays: RANKS.flatMap((rank) => SUITS.map((suit): Card => `${rank}${suit}`)),
  });
}

function sweepStory(sun: boolean): Story {
  const position = sweepPosition(sun);
  return {
    args: { position, hand: '' },
    render: (args, context) => {
      const [state, setState] = createSignal(position);
      return renderHeartsTable(
        {
          ...args,
          get position() {
            return state();
          },
          get interactive() {
            return state() === position;
          },
          onAction: (action) => {
            const result = heartsRules.play(state(), action, '', []);
            if (result) setState(result.position);
          },
        },
        context
      );
    },
  };
}
/** The person took every point: the table stays full size and the choice sits under it. */
export const MoonDecision: Story = { ...sweepStory(false) };
/** The person took every trick where the sun is in play: the same choice at double the points. */
export const SunDecision: Story = { ...sweepStory(true) };

/** Another player shot the moon: the table says who is choosing, and nothing is offered here. */
export const OpponentChoosingMoon: Story = {
  args: {
    position: sweepPosition(false),
    hand: '',
    orientation: 'black',
    interactive: false,
  },
};

export const TableGuide: Story = {
  args: {
    position: 'hearts:1:play:0,0,0,0:0:2C3C4C5C2D3D4D2H:-',
    hand: '6C7C8C9DAD2SQSAS3H4HKH',
  },
  render: (args, context) =>
    withPreferences({ guide: true }, () => renderHeartsTable(args, context)),
};
export const BonusTrickGuide: Story = {
  ...TableGuide,
  args: {
    position: 'hearts:1:play:0,0,0,0:0:2C3C4C5C6DJD2H:-:jd',
    orientation: 'red',
    hand: '6C7C8C9DQDAD2SQSAS3H4HKH',
  },
  parameters: { table: { turn: 'red' } satisfies GameTableStory },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByText('Table guide'));
    const notes = canvas.getByRole('region', { name: 'Table guide' });
    await expect(notes).toHaveTextContent('Jack of diamonds is winning');
    await expect(notes).toHaveTextContent('-9 points so far');
  },
};

export const PassingGuide: Story = {
  render: (args, context) =>
    withPreferences({ guide: true }, () => renderHeartsTable(args, context)),
};
export const GuaranteedClaim: Story = {
  render: (args, context) => {
    const start = encodeHearts({
      ...INITIAL_HEARTS,
      phase: 'play',
      lead: 0,
      rules: {
        format: 'single',
        passing: 'none',
        moon: 'choice',
        jackOfDiamonds: false,
        shootTheSun: true,
        breaking: 'open',
      },
      plays: RANKS.slice(0, 11).flatMap((rank) =>
        SUITS.map((suit): Card => `${rank}${suit}`)
      ),
    });
    const [state, setState] = createSignal(start);
    return renderHeartsTable(
      {
        ...args,
        get position() {
          return state();
        },
        get hand() {
          return state() === start ? 'KCAC' : '';
        },
        onAction: (action) => {
          const result = heartsHands.resolve(
            state(),
            action,
            state() === start ? '1.2.3.4|KCAC|KDAD|KSAS|KHAH' : '1.2.3.4||||'
          );
          if ('action' in result) {
            const next = heartsRules.play(state(), result.action, '', []);
            if (next) setState(next.position);
          }
        },
      },
      context
    );
  },
};

export const ScoreProgression: Story = {
  args: {
    position: 'hearts:4:play:26,20,8,24:0::0,6,2,18',
    interactive: false,
    hand: null,
    replayMoves: [
      {
        label: '1',
        before: 'hearts:1:pass:0,0,0,0:-::-',
        after: 'hearts:2:pass:13,4,6,3:-::13,4,6,3',
      },
      {
        label: '2',
        before: 'hearts:2:pass:13,4,6,3:-::13,4,6,3',
        after: 'hearts:3:pass:26,14,6,6:-::13,10,0,3',
      },
      {
        label: '3',
        before: 'hearts:3:pass:26,14,6,6:-::13,10,0,3',
        after: 'hearts:4:play:26,20,8,24:0::0,6,2,18',
      },
    ],
  },
};

export const ForcedLead: Story = {
  render: (args, context) =>
    withPreferences({ forced: true }, () => {
      const start = 'hearts:1:play:0,0,0,0:0::-';
      const [state, setState] = createSignal(start);
      return renderHeartsTable(
        {
          ...args,
          get position() {
            return state();
          },
          get hand() {
            return state() === start
              ? '2C' + SOUTH_HAND.slice(2)
              : SOUTH_HAND.slice(2);
          },
          get interactive() {
            return state() === start;
          },
          onAction: (card) => {
            const next = heartsRules.play(state(), card, '', []);
            if (next) setState(next.position);
          },
        },
        context
      );
    }),
};

export const MoonDefense: Story = {
  render: (args, context) => {
    const start = 'hearts:1:play:0,0,0,0:0:2C3C4CACASQS2S3S7H3H:-';
    const [state, setState] = createSignal(start);
    return renderHeartsTable(
      {
        ...args,
        get position() {
          return state();
        },
        orientation: 'black',
        get hand() {
          return state() === start ? '4H5H' : '5H';
        },
        get interactive() {
          return state() === start;
        },
        onAction: (card) => {
          const next = heartsRules.play(start, card, '', []);
          if (!next) return;
          const reply = heartsBots.choose(
            next.position,
            'hard',
            () => 0,
            '2H8HAH'
          );
          if (!reply) return;
          const end = heartsRules.play(next.position, reply, '', []);
          if (end) setState(end.position);
        },
      },
      context
    );
  },
};

export const DiamondDeck: Story = {
  args: {
    position: 'hearts:1:play:0,0,0,0:0:2C3C4C5C2D3D4D2H:-',
    hand: '6C7C8C9DAD2SQSAS3H4HKH',
    interactive: false,
  },
  render: (args, context) =>
    withPreferences({ highFirst: true, diamondDeck: true }, () =>
      renderHeartsTable(args, context)
    ),
};

const moonHistory = heartsRules.moves('', '', [
  'pass:white',
  ...'2C AC 3C 4C KC 5C 6C 7C QC 8C 9C TC JC 2D 3D 4D AD 5D 6D 7D KD 8D 9D TD QD JD 2S 3S AS 4S 5S 6S KS 7S 8S 9S QS TS JS 2H TH 3H 4H 5H AH 6H 7H 8H KH 9H QH JH+deal'.split(
    ' '
  ),
]);

export const MoonDefenseReview: Story = {
  args: {
    position: 'hearts:2:pass:26,0,26,26:-::26,0,26,26',
    orientation: 'white',
    replay: true,
    interactive: false,
    hand: null,
    replayMoves: moonHistory,
    playedMoves: moonHistory,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const summary = await canvas.findByText('Score progression', {
      selector: 'summary',
    });
    summary.focus();
    await userEvent.keyboard('{Enter}');
    await expect(
      await canvas.findByText(/Trick 11 · South played 5♥ last/)
    ).toHaveTextContent('J♥ would take 4 penalty points and stop West’s moon.');
  },
};

export const MissedSweep: Story = {
  args: {
    position: 'hearts:2:pass:25,1,0,0:-::25,1,0,0',
    interactive: false,
    hand: null,
    replayMoves: [
      {
        label: '1',
        before:
          'hearts:1:play:0,0,0,0:0:2C3C5C8CADJD3D7DTS3S5S8S9SAS6S4S6DKD8DTDTC4CKH9C7S2SKSJS2H7H4H5HAC6CKCJHQC7C4D5DJC6H3HAHQD9D9HQH2D8HQS:-',
        action: 'TH',
        after: 'hearts:2:pass:25,1,0,0:-::25,1,0,0',
      },
    ],
  },
};

export const PrivateRules: Story = {
  render: () => {
    const [position, setPosition] = createSignal(heartsRules.initial());
    return (
      <Region purpose="preparation">
        <GameFrameOptions
          options={heartsFrame.options}
          position={position()}
          editable={true}
          apply={(choice) => {
            const next = heartsRules.configuration?.apply(position(), choice);
            if (!next) throw new Error('Invalid table option');
            setPosition(next);
            return Promise.resolve();
          }}
        />
      </Region>
    );
  },
};

export const TwoCardPass: Story = {
  args: { position: 'hearts:1:pass:0,0,0,0:-::-:g75.p2' },
};

export const PrivateReview: Story = {
  args: {
    position: 'hearts:2:pass:13,4,6,3:-::13,4,6,3',
    interactive: false,
    hand: null,
    privateChoices: [
      { side: 'white', ply: 0, hand: SOUTH_HAND, commitment: '6CACTD' },
    ],
    replayMoves: [
      {
        label: 'Pass left',
        before: heartsRules.initial(),
        after: 'hearts:1:play:0,0,0,0:0::-',
      },
      {
        label: 'Last card',
        before: 'hearts:1:play:0,0,0,0:0::-',
        after: 'hearts:2:pass:13,4,6,3:-::13,4,6,3',
      },
    ],
  },
};

export const MatchedDeal: Story = {
  parameters: { table: { peopleListed: true } },
  render: (args, context) => {
    const start = heartsRules.matchedInitial?.() ?? '';
    const [position, setPosition] = createSignal(start);
    return renderHeartsTable(
      {
        ...args,
        get position() {
          return position();
        },
        get hand() {
          return position() === start
            ? SOUTH_HAND
            : SOUTH_HAND.replace('6C', '');
        },
        get interactive() {
          return position() === start;
        },
        onAction: (card) => {
          const result = heartsHands.resolve(start, card, writeHidden(DEAL));
          if (!('action' in result)) return;
          const played = heartsRules.play(start, result.action, '', []);
          if (played) setPosition(played.position);
        },
      },
      context
    );
  },
};

/** Resigned against three bots: how it ended stands whole above the table on a phone. */
export const LostToBots: Story = {
  args: { interactive: false },
  parameters: {
    table: {
      mode: 'vs-bot',
      ending: { winner: 'black', reason: 'resignation' },
    } satisfies GameTableStory,
  },
};
