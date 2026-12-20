import { ResumeGame } from '@pkgs/game-ui-client-ts/return-to-game';
import { games } from '@pkgs/game-ui-client-ts/testing/examples/game-ids';
import type { JSX } from '@solidjs/web';
import { useArgs } from 'storybook/preview-api';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import {
  GameHomeScreenView,
  type GameHomeScreenViewProps,
  type GameMenuChoiceView,
} from './game-home-screen-view';
import { storyGame } from './game-menu-catalog.example';

function sharedChoices(name: string): readonly GameMenuChoiceView[] {
  return [
    {
      screen: 'multiplayer',
      title: 'Find rated match',
      caption: `Meet another ${name} player`,
    },
    {
      screen: 'vs-human',
      title: 'Play with friends',
      caption: 'Play the people in this space',
    },
    {
      screen: 'vs-bot',
      title: 'Play against bots',
      caption: 'Play on your own, against a bot',
    },
    {
      screen: 'history',
      title: 'History and stats',
      caption: 'Review your games, wins and draws',
    },
  ];
}

const CHOICES = sharedChoices('Connect Four');

const PUZZLE_CHOICES: readonly GameMenuChoiceView[] = [
  ...sharedChoices('Chess').slice(0, 2),
  {
    screen: 'puzzle',
    title: 'Solve rated puzzles',
    caption: 'Solve rated puzzles and climb the ladder',
  },
  {
    screen: 'history',
    title: 'History and stats',
    caption: 'Your games and puzzle stats',
  },
  { screen: 'settings', title: 'Settings', caption: 'Board and pieces' },
];

const meta = {
  id: 'screens-game-home',
  title: 'Screens/Space/Game home/Home',
  component: GameHomeScreenView,
  tags: ['autodocs'],
  parameters: {
    appRouter: true,
    catalogLesson: true,
    controls: { exclude: ['choices', 'subtitle', 'lesson'] },
  },
  render: (args, context) => (
    <GameHomeScreenView
      Study={args.Study}
      title={args.title}
      speaker={args.speaker}
      subtitle={args.subtitle}
      players={args.players}
      cues={args.cues}
      progress={args.progress}
      choices={args.choices}
      onChoose={args.onChoose}
      opening={args.opening}
      place={args.place}
      onOpen={args.onOpen}
      gameId={storyGame(context.loaded, { id: args.gameId }).id}
      lesson={storyGame(context.loaded, { id: args.gameId }).lesson}
    />
  ),
  args: {
    title: 'Connect Four',
    gameId: games.connectFour,
    subtitle: 'Drop discs and line up four',
    players: 2,
    choices: CHOICES,
    onChoose: fn(),
    place: { screen: 'home' },
    onOpen: fn(),
  },
} satisfies Meta<GameHomeScreenViewProps>;
export default meta;
type Story = StoryObj<typeof meta>;

/**
 * The game's name, what it is and how many play, over every way in as equal
 * rows in the one order all games share: the ways to play, then looking
 * back and learning.
 */
export const SharedChoices: Story = {
  parameters: {
    storyRoute: {
      pathname: '/space/story-room',
      tab: false,
      spaceBody: 'shell',
      spaceTitle: 'Connect Four',
    },
  },
};

/** A game offering puzzles and settings: puzzles follow the ways to play, settings close the list. */
export const WithPuzzlesAndSettings: Story = {
  parameters: {
    storyRoute: {
      pathname: '/space/story-room',
      tab: false,
      spaceBody: 'shell',
      spaceTitle: 'Chess',
    },
  },
  args: {
    title: 'Chess',
    gameId: games.chess,
    subtitle: 'The classic game of kings',
    choices: PUZZLE_CHOICES,
  },
};

function NoStudy(): JSX.Element {
  return undefined;
}

/**
 * The longest menu a game can have: every way to play, puzzles, the looks
 * back, practice, lessons and settings, still one list of equal rows.
 */
export const EveryChoice: Story = {
  args: {
    title: 'Chess',
    gameId: games.chess,
    subtitle: 'The classic game of kings',
    Study: NoStudy,
    choices: [
      ...sharedChoices('Chess').slice(0, 3),
      {
        screen: 'tournaments',
        title: 'Tournaments',
        caption: 'Play a round robin or Swiss in this space',
      },
      ...PUZZLE_CHOICES.slice(2),
    ],
  },
};

/**
 * A row says what is happening behind it right now: a search under way,
 * lessons already done. A row with nothing going on stays a bare title.
 */
export const LiveStatus: Story = {
  args: {
    choices: [
      {
        screen: 'multiplayer',
        title: 'Find rated match',
        caption: 'Meet another Connect Four player',
        status: 'Searching for an opponent…',
      },
      ...CHOICES.slice(1),
    ],
  },
  render: (args, context) => {
    const game = storyGame(context.loaded, { id: args.gameId });
    const done = new Set(game.lesson?.slice(0, 2).map((step) => step.id));
    return (
      <GameHomeScreenView
        title={args.title}
        subtitle={args.subtitle}
        players={args.players}
        choices={args.choices}
        onChoose={args.onChoose}
        place={args.place}
        onOpen={args.onOpen}
        gameId={game.id}
        lesson={game.lesson}
        progress={{ completed: (id) => done.has(id), finish: fn() }}
      />
    );
  },
};

/**
 * A game already under way is offered above the menu, so returning to it
 * comes before starting another; finding a new opponent says why it waits.
 */
export const GameUnderWay: Story = {
  args: {
    choices: [
      {
        screen: 'multiplayer',
        title: 'Find rated match',
        caption: 'Meet another Connect Four player',
        status: 'Finish your game first',
      },
      ...CHOICES.slice(1),
    ],
  },
  decorators: [
    (Story) => (
      <>
        <ResumeGame
          scope="space"
          required={false}
          kind="custom"
          onReturn={fn()}
        />
        <Story />
      </>
    ),
  ],
};

/** The row just tapped is marked busy until the screen it names shows. */
export const OpeningChoice: Story = {
  args: { opening: 'vs-human' },
};

/** A bigger game finds players rather than one opponent; the lesson follows its ways to play. */
export const ManyPlayers: Story = {
  args: {
    title: 'Hearts',
    gameId: games.hearts,
    subtitle: 'Avoid hearts and the queen of spades',
    players: 4,
    choices: [
      {
        screen: 'multiplayer',
        title: 'Find rated match',
        caption: 'Meet 3 other Hearts players',
      },
      {
        screen: 'vs-human',
        title: 'Play with friends',
        caption: 'Play the people in this space',
      },
      {
        screen: 'vs-bot',
        title: 'Play against bots',
        caption: 'Play on your own, against bots',
      },
    ],
  },
};

/** A puzzle-only game: playing, building and its history are separate choices, with a direct route to its lesson. */
export const OwnChoicesOnly: Story = {
  args: {
    title: 'Numberlink',
    gameId: games.numberlink,
    subtitle: 'Connect every pair of numbers',
    players: 1,
    choices: [
      {
        screen: 'puzzle-library',
        title: 'Solve puzzles',
        caption: 'Continue or start the next puzzle',
      },
      {
        screen: 'puzzle-build',
        title: 'Create puzzles',
        caption: 'Make your own puzzles and packs',
      },
      {
        screen: 'puzzle-history',
        title: 'History and stats',
        caption: 'Puzzles you solved and left unfinished',
      },
    ],
  },
};

/** Long names and captions wrap inside the primary control and the rows. */
export const LongContent: Story = {
  args: {
    title: 'Connect Four: the extended tournament edition',
    choices: [
      {
        screen: 'multiplayer',
        title: 'Find an opponent among friends, family and bots of every level',
        caption:
          'With the people in this space, or bots, then agree the clock and the rules before anyone moves',
      },
      ...CHOICES.slice(1),
    ],
  },
};

/** Pressing the primary control opens the screen it names. */
export const OpenChoice: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByText('Find rated match'));
    await expect(args.onChoose).toHaveBeenCalledWith('multiplayer');
  },
};

/** History opens directly from the game menu. */
export const OpenHistory: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByTestId('game-choice-history'));
    await expect(args.onChoose).toHaveBeenCalledWith('history');
  },
};

/** The how to play row opens the lesson. */
export const OpenHowToPlay: Story = {
  parameters: { test: { restoreMocks: false } },
  render: (args, context) => {
    const [, updateArgs] = useArgs();
    return (
      <GameHomeScreenView
        Study={args.Study}
        title={args.title}
        speaker={args.speaker}
        subtitle={args.subtitle}
        cues={args.cues}
        progress={args.progress}
        choices={args.choices}
        onChoose={args.onChoose}
        place={args.place}
        gameId={storyGame(context.loaded, { id: args.gameId }).id}
        lesson={storyGame(context.loaded, { id: args.gameId }).lesson}
        onOpen={(place) => {
          args.onOpen(place);
          updateArgs({ place });
        }}
      />
    );
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByTestId('game-choice-how-to-play'));
    await expect(args.onOpen).toHaveBeenCalledWith({ screen: 'how-to-play' });
    const classroomLoad = { timeout: 10_000 };
    await userEvent.click(
      await canvas.findByTestId('practice-lesson-1', undefined, classroomLoad)
    );
    await expect(
      await canvas.findByTestId('practice-prompt', undefined, classroomLoad)
    ).toBeVisible();
  },
};

export const ClassicQuoridor: Story = {
  parameters: {
    storyRoute: {
      pathname: '/space/story-room',
      tab: false,
      spaceBody: 'shell',
      spaceTitle: 'Quoridor',
    },
  },
  args: {
    title: 'Quoridor',
    gameId: games.quoridor,
    subtitle: 'Race your pawn across the board. Shape the path with walls.',
    choices: [
      {
        screen: 'multiplayer',
        title: 'Find rated match',
        caption: 'Find players for your chosen mode',
      },
      ...CHOICES.filter((choice) => choice.screen !== 'multiplayer'),
    ],
  },
};
