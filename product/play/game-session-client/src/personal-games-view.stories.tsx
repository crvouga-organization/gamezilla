import { present } from '@platform/assert-shared/present';
import { games } from '@product/game-ui-client/testing/examples/game-ids';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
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
const fromSpaces = {
  games: [
    { value: games.chess, label: 'Chess' },
    { value: games.connectFour, label: 'Connect Four' },
  ],
  load: () => ({ ready: Promise.resolve(true), unsubscribe: fn() }),
};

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
        fromSpaces={context.parameters['offline'] ? 'offline' : fromSpaces}
        names={names}
        friends={friends}
        onBack={args.onBack}
      />
    );
  },
} satisfies Meta<typeof PersonalGamesView>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Overview: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('Latest games · 36')).toBeVisible();
    await expect(canvas.getAllByTestId('personal-result')).toHaveLength(8);
    await expect(canvas.queryByTestId('personal-by')).toBeNull();
  },
};
export const Loading: Story = { parameters: { games: -1 } };
export const Empty: Story = {
  parameters: { games: 0 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByText('No finished games on this device')
    ).toBeVisible();
    await expect(
      canvas.getByRole('button', { name: /Choose a game/ })
    ).toBeEnabled();
  },
};
export const Offline: Story = {
  parameters: { games: 0, offline: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText(/You’re offline/)).toBeVisible();
    await expect(
      canvas.queryByRole('button', { name: /Choose a game/ })
    ).toBeNull();
  },
};
export const Large: Story = { parameters: { games: 10000 } };
async function compare(canvas: HTMLElement) {
  const page = within(canvas.ownerDocument.body);
  await userEvent.click(await page.findByRole('button', { name: 'Compare' }));
  return within(await page.findByRole('dialog', { name: 'Compare results' }));
}

export const CompareResults: Story = {
  play: async ({ canvasElement }) => {
    const sheet = await compare(canvasElement);
    await expect(await sheet.findByText('Compare results by')).toBeVisible();
    await expect(sheet.getByText('22 wins · 5 draws · 9 losses')).toBeVisible();
    await expect(
      sheet.getAllByText('Includes 4 losses on time. 2 games imported.')
    ).toHaveLength(2);
    await expect(sheet.getByText('Rating')).toBeVisible();
  },
};

async function openComparison(canvas: HTMLElement, by: string, name: RegExp) {
  const sheet = await compare(canvas);
  await userEvent.click(await sheet.findByText(by));
  const group = await sheet.findByRole('button', { name });
  await userEvent.tab();
  await expect(group).toHaveFocus();
  await userEvent.keyboard('{Enter}');
  const back = await sheet.findByRole('button', { name: 'All comparisons' });
  await expect(back).toHaveFocus();
  return sheet;
}

export const HeadToHead: Story = {
  play: async ({ canvasElement }) => {
    const sheet = await openComparison(canvasElement, 'Friends', /^Jordan\b/);
    await userEvent.keyboard('{Enter}');
    await expect(
      await sheet.findByRole('button', { name: /^Jordan\b/ })
    ).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    await expect(await sheet.findByText('Connect Four')).toBeVisible();
    await expect(sheet.getByText('15 wins · 4 draws · 6 losses')).toBeVisible();
    await expect(sheet.getByText('Show games')).toBeVisible();
  },
};

export const RatingTrend: Story = {
  play: async ({ canvasElement }) => {
    const sheet = await openComparison(
      canvasElement,
      'Rating',
      /^Chess · blitz\b/
    );
    await expect(await sheet.findByText('+70')).toBeVisible();
    await expect(
      sheet.getByText(/Starting ratings from 1410 to 1480/)
    ).toBeVisible();
  },
};

async function findImported(canvasElement: HTMLElement) {
  const canvas = within(canvasElement);
  await userEvent.type(
    inputWithin(await canvas.findByTestId('personal-search')),
    'imported italian'
  );
  await expect(await canvas.findByText(/Imported ·/)).toBeVisible();
  return canvas;
}

export const FindImported: Story = {
  play: async ({ canvasElement }) => {
    const canvas = await findImported(canvasElement);
    await expect(canvas.getByText('1 matching game')).toBeVisible();
  },
};

export const ReopenImported: Story = {
  play: async ({ canvasElement }) => {
    const canvas = await findImported(canvasElement);
    await userEvent.click(canvas.getByTestId('personal-result'));
    const page = within(canvasElement.ownerDocument.body);
    const game = within(
      await page.findByRole('dialog', { name: 'Game result' })
    );
    await expect(game.getByText('Italian Game')).toBeVisible();
    await expect(game.getByText('Jordan')).toBeVisible();
  },
};

export const FindRival: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const field = inputWithin(await canvas.findByTestId('personal-search'));
    await userEvent.type(field, '@Lena');
    await userEvent.click(
      within(canvas.getByTestId('personal-filter')).getByText('Won')
    );
    await expect(await canvas.findByText('5 matching games')).toBeVisible();
    await expect(canvas.getAllByTestId('personal-result')).toHaveLength(5);
  },
};

export const ReturnToResults: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const field = inputWithin(await canvas.findByTestId('personal-search'));
    await userEvent.type(field, '@Jordan');
    await userEvent.click(
      within(canvas.getByTestId('personal-filter')).getByText('Won')
    );
    await userEvent.click(await canvas.findByText('Show older games'));
    const results = canvas.getAllByTestId('personal-result');
    await expect(results).toHaveLength(15);
    const older = present(results.at(-1), 'oldest game against Jordan');
    older.scrollIntoView({ block: 'center', inline: 'nearest' });
    await userEvent.click(older);
    const page = within(canvasElement.ownerDocument.body);
    const dialog = await page.findByRole('dialog', { name: 'Game result' });
    await expect(within(dialog).getByText('Jordan')).toBeVisible();
    await userEvent.click(within(dialog).getByTestId('personal-result-close'));
    await waitFor(() => expect(older).toHaveFocus());
    await expect(field).toHaveValue('@Jordan');
    await expect(canvas.getAllByTestId('personal-result')).toHaveLength(15);
  },
};

export const NoMatches: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(
      inputWithin(await canvas.findByTestId('personal-search')),
      'Sam timeout'
    );
    await expect(await canvas.findByText('0 matching games')).toBeVisible();
    await expect(canvas.getByText('Show all games')).toBeVisible();
  },
};
