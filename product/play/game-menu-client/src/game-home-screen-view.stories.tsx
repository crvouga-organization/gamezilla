import { ResumeGame } from '@product/game-ui-client/return-to-game';
import { games } from '@product/game-ui-client/testing/examples/game-ids';
import type { JSX } from '@solidjs/web';
import { useArgs } from 'storybook/preview-api';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import {
  GameHomeScreenView,
  type GameHomeScreenViewProps,
  type GameMenuChoiceView,
  usePresetAction,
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

const PUZZLE_MODES: readonly GameMenuChoiceView[] = [
  {
    screen: 'puzzle',
    title: 'Puzzle Feed',
  },
  { screen: 'puzzle-daily', title: 'Daily Puzzle' },
  {
    screen: 'puzzle-sprint',
    title: 'Puzzle Sprint',
  },
  {
    screen: 'puzzle-survival',
    title: 'Puzzle Survival',
  },
];
const PUZZLE_CHOICES: readonly GameMenuChoiceView[] = [
  ...CHOICES.slice(0, 2),
  ...PUZZLE_MODES,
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

/** Puzzle Feed opens directly. Daily, Sprint and Survival share one chooser. */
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
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    const more = await canvas.findByRole('button', { name: /More puzzles/ });
    await expect(more).toHaveTextContent('Daily · Sprint · Survival');
    for (const choice of PUZZLE_MODES) {
      if (choice.screen !== 'puzzle') await userEvent.click(more);
      const button = await page.findByTestId(`game-choice-${choice.screen}`);
      await userEvent.click(button);
      await expect(args.onChoose).toHaveBeenLastCalledWith(choice.screen);
      await waitFor(() => expect(page.queryByRole('dialog')).toBeNull());
    }
  },
};

/** Keyboard users can dismiss the chooser and reopen it at the same row. */
export const OpenPuzzleModes: Story = {
  ...WithPuzzlesAndSettings,
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    const more = await page.findByRole('button', { name: /More puzzles/ });
    more.focus();
    await userEvent.keyboard('{Enter}');
    const dialog = await page.findByRole('dialog', { name: 'More puzzles' });
    await waitFor(() => expect(dialog).toHaveFocus());
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(more).toHaveFocus());
    await userEvent.keyboard(' ');
    await expect(
      await page.findByRole('button', { name: 'Daily Puzzle' })
    ).toBeVisible();
  },
};

/** The previous clock is identified in text. Keyboard activation starts the named preset. */
export const SetupPresets: Story = {
  parameters: WithPuzzlesAndSettings.parameters ?? {},
  args: {
    ...WithPuzzlesAndSettings.args,
    choices: [...CHOICES.slice(0, 3), ...PUZZLE_MODES, ...CHOICES.slice(3)],
  },
  render: (args, context) => {
    const action = usePresetAction();
    const game = storyGame(context.loaded, { id: games.chess });
    return (
      <GameHomeScreenView
        title={args.title}
        gameId={args.gameId}
        subtitle={args.subtitle}
        choices={args.choices}
        onChoose={args.onChoose}
        onOpen={args.onOpen}
        place={args.place}
        presets={game.presentation?.frame.presets?.map((preset) => ({
          key: preset.id,
          label: preset.label(),
          action: action(preset),
          last: preset.id === '5+3',
          start: () => {
            args.onChoose(preset.id);
          },
        }))}
      />
    );
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const last = await canvas.findByRole('button', {
      name: /Last played.*5 min.*3 sec/,
    });
    last.focus();
    await userEvent.keyboard('{Enter}');
    await expect(args.onChoose).toHaveBeenLastCalledWith('5+3');
    await userEvent.click(
      canvas.getByRole('button', { name: /Play against bots.*Custom/ })
    );
    await expect(args.onChoose).toHaveBeenLastCalledWith('vs-bot');
  },
};

function NoStudy(): JSX.Element {
  return undefined;
}

/**
 * Regular play, the puzzle feed and the other puzzle modes precede
 * history, practice, lessons and settings.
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
        title: 'Puzzle Packs',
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
