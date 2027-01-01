import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { PersonalGamesView } from './personal-games-view';
import { createPersonalIndex, type PersonalGame } from './personal-history';
import { inputWithin } from './story-field.example';

const names = new Map([
  ['a', 'Jordan'],
  ['b', 'Lena'],
  ['c', 'Sam'],
]);
const friends = new Set(['a', 'b']);
function boardDetails(i: number) {
  const white = i % 2 === 1;
  return {
    opening: white ? 'Italian Game' : 'Sicilian Defense',
    colour: white ? 'white' : 'black',
    clock: white ? '3+2' : '5+0',
    strength: white ? 'weaker' : 'stronger',
    rating: {
      pool: 'Chess · blitz',
      start: 1480 - (i % 60) * 2,
      delta: i % 4 === 0 ? -6 : 8,
    },
  };
}
function records(size: number) {
  return Array.from({ length: size }, (_, i): PersonalGame => {
    const board = i % 3 !== 1;
    return {
      id: String(i),
      game: board ? 'Chess' : 'Connect Four',
      at: Date.UTC(2026, 3, 22, 12) - i * 36000000,
      people: [i % 5 === 2 ? 'b' : i % 7 === 6 ? 'c' : 'a'],
      result: i % 4 === 0 ? 'lost' : i % 5 === 3 ? 'draw' : 'won',
      timedOut: board && i % 8 === 0,
      imported: board && i % 11 === 3,
      ...(board ? boardDetails(i) : {}),
    };
  });
}

const meta = {
  id: 'screens-profile-personal',
  title: 'Screens/Profile/Matches/My games and stats',
  component: PersonalGamesView,
  parameters: {
    appRouter: true,
    storyRoute: { pathname: '/profile/games', tab: false, spaceBody: false },
  },
  args: { onBack: fn(), names, friends, history: undefined },
  render: (args, context) => {
    const size = Number(context.parameters['games'] ?? 36);
    const history =
      size < 0 ? undefined : createPersonalIndex().replace(records(size));
    return (
      <PersonalGamesView
        history={history}
        names={names}
        friends={friends}
        onBack={args.onBack}
      />
    );
  },
} satisfies Meta<typeof PersonalGamesView>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Overview: Story = {};
export const Loading: Story = { parameters: { games: -1 } };
export const Empty: Story = { parameters: { games: 0 } };
export const Large: Story = { parameters: { games: 10000 } };
export const HeadToHead: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByText('Friends'));
    await userEvent.click(await canvas.findByText('Jordan'));
    await expect(await canvas.findByText('Connect Four')).toBeVisible();
  },
};
export const FindImported: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(
      inputWithin(await canvas.findByTestId('personal-search')),
      'imported italian'
    );
    await expect(await canvas.findByText(/Imported ·/)).toBeVisible();
  },
};
