import { ResumeGame } from '@product/game-ui-client/return-to-game';
import { games } from '@product/game-ui-client/testing/examples/game-ids';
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

const SETTINGS = { screen: 'settings', title: 'Settings' };

const CHOICES: readonly GameMenuChoiceView[] = [
  { screen: 'multiplayer', title: 'Find a match' },
  { screen: 'vs-human', title: 'Play with friends' },
  { screen: 'vs-bot', title: 'Play against bots' },
  { screen: 'history', title: 'History and stats' },
  SETTINGS,
];

const PUZZLE_CHOICES: readonly GameMenuChoiceView[] = [
  ...CHOICES.slice(0, 2),
  {
    screen: 'puzzle',
    title: 'Solve rated puzzles',
  },
  {
    screen: 'history',
    title: 'History and stats',
  },
  SETTINGS,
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
        opening={args.opening}
        onChoose={args.onChoose}
        place={args.place}
        gameId={storyGame(context.loaded, { id: args.gameId }).id}
        lesson={storyGame(context.loaded, { id: args.gameId }).lesson}
        onOpen={(place) => {
          args.onOpen(place);
          if (place.screen !== 'study') updateArgs({ place });
        }}
      />
    );
  },
  args: {
    title: 'Connect Four',
    gameId: games.connectFour,
    subtitle: 'Drop discs and line up four',
    choices: CHOICES,
    onChoose: fn(),
    place: { screen: 'home' },
    onOpen: fn(),
  },
} satisfies Meta<GameHomeScreenViewProps>;
export default meta;
type Story = StoryObj<typeof meta>;

/**
 * The game's name and ways to play above history and lessons.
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
 * back, practice, lessons and settings, all directly accessible.
 */
export const EveryChoice: Story = {
  args: {
    title: 'Chess',
    gameId: games.chess,
    subtitle: 'The classic game of kings',
    Study: NoStudy,
    choices: [
      ...CHOICES.slice(0, 3),
      {
        screen: 'tournaments',
        title: 'Tournaments',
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
        title: 'Find a match',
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
        title: 'Find a match',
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
    choices: [
      {
        screen: 'multiplayer',
        title: 'Find a match',
      },
      {
        screen: 'vs-human',
        title: 'Play with friends',
      },
      {
        screen: 'vs-bot',
        title: 'Play against bots',
      },
      SETTINGS,
    ],
  },
};

/** A puzzle-only game: playing, building and its history are separate choices, with a direct route to its lesson. */
export const OwnChoicesOnly: Story = {
  parameters: {
    storyRoute: {
      pathname: '/space/story-room',
      tab: false,
      spaceBody: 'shell',
      spaceTitle: 'Numberlink',
    },
  },
  args: {
    title: 'Numberlink',
    gameId: games.numberlink,
    subtitle: 'Connect every pair of numbers',
    choices: [
      {
        screen: 'puzzle-library',
        title: 'Solve puzzles',
      },
      {
        screen: 'puzzle-build',
        title: 'Create puzzles',
      },
      {
        screen: 'puzzle-history',
        title: 'History and stats',
      },
      SETTINGS,
    ],
  },
};

/** Long names wrap inside the primary control and the rows. */
export const LongContent: Story = {
  args: {
    title: 'Connect Four: the extended tournament edition',
    choices: [
      {
        screen: 'multiplayer',
        title: 'Find an opponent among friends, family and bots of every level',
      },
      ...CHOICES.slice(1),
    ],
  },
};

/** Pressing the primary control opens the screen it names. */
export const OpenChoice: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByText('Find a match'));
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
        title: 'Find a match',
      },
      ...CHOICES.filter((choice) => choice.screen !== 'multiplayer'),
    ],
  },
};

import {gameChoices} from './game-menu-choices';
import {createSignal, Show, flush} from 'solid-js';
export const Atlas: Story = {
  render: (args,context) => {
    const list = Array.from(globalThis.__menuGames.values());
    globalThis.menuList = list.map(g=>({id:g.shared.id,name:g.mode?.game??g.title,mode:g.mode?.name}));
    const [current,choose] = createSignal(list[0]);
    globalThis.chooseMenu=i=>{choose(list[i]);flush()};
    return <Show when={current()} keyed>{g=>{
      const rows=gameChoices(g,k=>g.shared.registration?.capabilities[k]!==undefined).map(c=>({screen:c.screen,title:c.title()}));
      return <GameHomeScreenView gameId={g.shared.id} title={g.mode?.game??g.title} subtitle={g.caption} Study={g.presentation?.Study} lesson={g.lesson} choices={rows} onChoose={args.onChoose} onOpen={args.onOpen} place={{screen:'home'}}/>
    }}</Show>
  }
};
