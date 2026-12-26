import { games } from '@product/game-ui-client/testing/examples/game-ids';
import {
  AVERY,
  JORDAN,
  MORGAN,
  ROBIN,
} from '@product/spaces-client/spaces-story.example';
import { createSignal, untrack } from 'solid-js';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { playedGame, STORY_NOW } from './tournament-story.example';
import { WEEK } from './weekly-standings';
import { WeeklyStandings, type WeeklyView } from './weekly-standings-view';

const NAMES = new Map(
  [AVERY, JORDAN, MORGAN, ROBIN].map((person) => [person.id, person.name])
);

const thisWeek = [
  playedGame('week-1', [AVERY.id, JORDAN.id]),
  playedGame('week-2', [MORGAN.id, AVERY.id]),
  playedGame('week-3', [JORDAN.id, MORGAN.id], { winner: 'draw' }),
  playedGame('week-4', [ROBIN.id, AVERY.id], { winner: 'black' }),
];
const lastWeek = playedGame('week-0', [JORDAN.id, ROBIN.id], {
  startedAt: STORY_NOW - WEEK - 60_000,
  endedAt: STORY_NOW - WEEK,
});

const meta = {
  id: 'screens-history-weekly',
  title: 'Screens/Space/History/Weekly standings',
  component: WeeklyStandings,
  render: (args) => {
    const [view, setView] = createSignal<WeeklyView>(untrack(() => args.view));
    return (
      <WeeklyStandings
        sessions={args.sessions}
        view={view()}
        gameId={args.gameId}
        gameName={args.gameName}
        myId={args.myId}
        identify={args.identify}
        name={args.name}
        title={args.title}
        choose={(next) => {
          args.choose(next);
          setView(next ?? {});
        }}
        open={args.open}
      />
    );
  },
  tags: ['autodocs'],
  parameters: {
    appRouter: true,
    controls: { exclude: ['sessions', 'view'] },
  },
  args: {
    sessions: { current: null, history: [lastWeek, ...thisWeek] },
    view: {},
    gameId: games.connectFour,
    gameName: 'Connect Four',
    myId: AVERY.id,
    identify: () => games.connectFour,
    name: (person) => NAMES.get(person) ?? 'Player',
    title: () => 'Connect Four',
    choose: fn(),
    open: fn(),
  },
} satisfies Meta<typeof WeeklyStandings>;
export default meta;
type Story = StoryObj<typeof meta>;

/** This week's table: everyone who finished a qualifying game, by points. */
export const ThisWeek: Story = {};

/** One player's week: their results in short, then each game to open. */
export const OnePlayer: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByText('6 points'));
    await expect(await canvas.findByTestId('weekly-summary')).toHaveTextContent(
      '2 wins · 0 shared wins · 0 draws · 1 loss'
    );
    await userEvent.click(
      canvas.getAllByTestId('weekly-result')[0] ?? canvasElement
    );
    await expect(args.open).toHaveBeenCalled();
  },
};

/** An earlier week, for one game only, with the way back to a newer week. */
export const EarlierWeekOfOneGame: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('radio', { name: 'Connect Four' })
    );
    await userEvent.click(canvas.getByText('Previous active week'));
    await expect(await canvas.findByText('Newer week')).toBeVisible();
    await expect(canvas.getAllByTestId('weekly-player')).toHaveLength(2);
  },
};

/** Nobody has finished a qualifying game this week. */
export const NoGamesYet: Story = {
  args: { sessions: { current: null, history: [] } },
};
