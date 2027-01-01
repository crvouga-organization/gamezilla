import { present } from '@platform/assert-shared/present';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import type { SavedGames } from './archive-controls';
import { PEOPLE } from './game-frame-story.example';
import {
  createHistoryControls,
  type GameHistoryPlayer,
  type GameHistoryRow,
  GameHistoryScreenView,
  type HistoryData,
} from './game-history-screen-view';
import { ModedHistory } from './game-history-story.example';
import { inputWithin } from './story-field.example';

const NOW = 1_700_000_000_000;
const HOUR = 3_600_000;
const ago = (hours: number): string =>
  new Date(NOW - hours * HOUR).toISOString();

const JORDAN: GameHistoryPlayer = {
  person: PEOPLE.jordan,
  plainName: 'jordan_plays',
  bot: false,
  local: false,
};
const BOT: GameHistoryPlayer = {
  person: '',
  plainName: '',
  bot: true,
  local: false,
};

const RECORDS: readonly GameHistoryRow[] = [
  {
    id: 'game-4',
    players: [JORDAN],
    outcome: 'won',
    label: 'By four in a row',
    endedAt: ago(2),
  },
  {
    id: 'game-3',
    players: [BOT],
    outcome: 'draw',
    label: 'Drawn',
    endedAt: ago(26),
  },
  {
    id: 'game-2',
    players: [{ person: '', plainName: '', bot: false, local: true }],
    outcome: 'lost',
    label: 'By resignation',
    endedAt: ago(70),
  },
  {
    id: 'game-1',
    players: [
      { person: PEOPLE.morgan, plainName: 'morgan', bot: false, local: false },
      JORDAN,
    ],
    outcome: null,
    label: '',
    winners: [JORDAN],
    endedAt: ago(170),
  },
];

const ignore = () => undefined;

const meta = {
  id: 'screens-history-games',
  title: 'Screens/Space/History/Games',
  component: GameHistoryScreenView,
  render: (args) => {
    const controls = createHistoryControls();
    return (
      <GameHistoryScreenView
        controls={controls}
        loading={args.loading}
        statistics={args.statistics}
        records={args.records}
        denial={args.denial}
        modeControl={args.modeControl}
        bookmarks={args.bookmarks}
        onLoadMore={args.onLoadMore}
        onWeekly={args.onWeekly ?? ignore}
        onTournaments={args.onTournaments ?? ignore}
        onPlay={args.onPlay}
        onSelect={args.onSelect}
      />
    );
  },
  tags: ['autodocs'],
  parameters: {
    appRouter: true,
    controls: { exclude: ['records', 'denial', 'people', 'statistics'] },
  },
  args: {
    loading: false,
    statistics: { wins: 1, losses: 1, draws: 1 },
    records: RECORDS,
    onSelect: fn(),
  },
} satisfies Meta<HistoryData>;
export default meta;
type Story = StoryObj<Omit<typeof meta, 'component'>>;

/** Finished games, newest first, under the person's wins, losses and draws. */
export const Populated: Story = {};

export const BotLevels: Story = {
  args: {
    records: [
      {
        id: 'earlier-hard-game',
        players: [{ ...BOT, plainName: 'Bot (hard)' }],
        outcome: 'lost',
        label: 'By four in a row',
        endedAt: ago(2),
      },
      {
        id: 'earlier-easy-game',
        players: [{ ...BOT, plainName: 'Bot (easy)' }],
        outcome: 'won',
        label: 'By four in a row',
        endedAt: ago(26),
      },
    ],
    statistics: { wins: 1, losses: 1, draws: 0 },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const search = inputWithin(
      await canvas.findByTestId('game-history-search')
    );
    await userEvent.type(search, '@hard');
    await expect(
      await canvas.findByTestId('game-history-record')
    ).toHaveTextContent('Bot (hard)');
    await userEvent.clear(search);
    await expect(
      await canvas.findAllByTestId('game-history-record')
    ).toHaveLength(2);
  },
};

/** The first read has not finished and nothing is known yet. */
export const Loading: Story = {
  args: {
    loading: true,
    records: [],
    statistics: { wins: 0, losses: 0, draws: 0 },
  },
};

/** No finished games yet: the empty state says what will appear and how to start. */
export const Empty: Story = {
  args: {
    records: [],
    statistics: { wins: 0, losses: 0, draws: 0 },
    onPlay: fn(),
  },
};

/**
 * The only game was cancelled while it was being set up: it reads "Nobody
 * else joined", and the totals stay at zero because nothing finished.
 */
export const CancelledSetup: Story = {
  args: {
    statistics: { wins: 0, losses: 0, draws: 0 },
    records: [
      {
        id: 'game-4',
        players: [],
        outcome: 'cancelled',
        label: 'Cancelled before the first move',
        endedAt: ago(5),
      },
    ],
  },
};

/** Long names stay on one row with their result under them. */
export const LongNames: Story = {
  args: {
    records: [
      {
        id: 'game-5',
        players: [
          {
            person: PEOPLE.morgan,
            plainName: 'morgan_who_plays_connect_four_every_single_day',
            bot: false,
            local: false,
          },
          {
            person: PEOPLE.robin,
            plainName: 'robin_the_unbeatable_column_strategist',
            bot: false,
            local: false,
          },
        ],
        outcome: null,
        label: 'Drawn',
        endedAt: ago(1),
      },
      ...RECORDS,
    ],
  },
};

const OPPONENTS: readonly GameHistoryPlayer[] = [
  JORDAN,
  { person: PEOPLE.morgan, plainName: 'morgan', bot: false, local: false },
  { person: PEOPLE.robin, plainName: 'robin', bot: false, local: false },
  BOT,
];
const ENDINGS = [
  { outcome: 'won', label: 'By four in a row' },
  { outcome: 'lost', label: 'By four in a row' },
  { outcome: 'draw', label: 'Drawn' },
  { outcome: 'won', label: 'By resignation' },
  { outcome: 'lost', label: 'By time' },
] as const;

const MANY_RECORDS: readonly GameHistoryRow[] = Array.from(
  { length: 24 },
  (_, index) => ({
    id: `game-many-${String(24 - index)}`,
    players: [OPPONENTS[index % OPPONENTS.length] ?? JORDAN],
    ...(ENDINGS[index % ENDINGS.length] ?? ENDINGS[0]),
    endedAt: ago(3 + index * 9),
  })
);

/** Many finished games: the list is long enough to scroll. */
export const Many: Story = {
  args: {
    records: MANY_RECORDS,
    statistics: { wins: 10, losses: 9, draws: 5 },
  },
};

/** One finished game. */
export const Single: Story = {
  args: {
    records: RECORDS.slice(0, 1),
    statistics: { wins: 1, losses: 0, draws: 0 },
  },
};

/** Someone who may not see this space's games sees the way forward instead. */
export const Denied: Story = {
  args: {
    records: [],
    denial: {
      subject: 'permission',
      title: 'Join this space to see its games',
      body: 'Games in a space are for the people in it.',
      action: { label: 'Join space', onPress: fn() },
      dataSet: { testid: 'game-history-denial', reason: 'not_granted' },
    },
  },
};

/** Choosing a game opens its replay. */
export const OpenRecord: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const rows = await canvas.findAllByTestId('game-history-record');
    await userEvent.click(present(rows[1], 'rows[1]'));
    await expect(args.onSelect).toHaveBeenCalledWith('game-3');
  },
};

/** A long list filtered to the games lost. */
export const FilteredLost: Story = {
  args: {
    records: MANY_RECORDS,
    statistics: { wins: 10, losses: 9, draws: 5 },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('radio', { name: /^Lost/ }));
    await expect(canvas.getByRole('radio', { name: /^Lost/ })).toBeChecked();
    await expect(canvas.queryAllByText('Won')).toHaveLength(0);
  },
};

/** A result nobody has had yet: the filter says so and how to see every game. */
export const FilteredEmpty: Story = {
  args: {
    records: MANY_RECORDS.filter((record) => record.outcome !== 'draw'),
    statistics: { wins: 10, losses: 9, draws: 0 },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('radio', { name: /^Draws/ }));
    await expect(
      await canvas.findByTestId('game-history-filter-empty')
    ).toBeVisible();
  },
};

/** A search that matches no finished game. */
export const SearchEmpty: Story = {
  args: { records: MANY_RECORDS },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(
      inputWithin(await canvas.findByTestId('game-history-search')),
      '@nobody_here'
    );
    await expect(await canvas.findByText('No matching games')).toBeVisible();
  },
};

const saved = (over: Partial<SavedGames> = {}): SavedGames => ({
  active: () => false,
  toggle: fn(),
  ready: () => true,
  failed: () => false,
  loadFailed: () => false,
  retry: fn(),
  ...over,
});

/** Load older games at the end of a long archive. */
export const Archive: Story = {
  args: {
    records: MANY_RECORDS,
    statistics: { wins: 10, losses: 9, draws: 5 },
    bookmarks: saved(),
    onLoadMore: fn(),
    onWeekly: fn(),
    onTournaments: fn(),
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const more = await canvas.findByTestId('game-history-load-more');
    more.scrollIntoView({ block: 'center', inline: 'nearest' });
    await expect(more).toBeVisible();
    await expect(more).toBeEnabled();
    await userEvent.click(more);
    await expect(args.onLoadMore).toHaveBeenCalledOnce();
  },
};

/** Saved games are chosen and none is saved yet: how to save one. */
export const NoSavedGames: Story = {
  args: { records: [], bookmarks: saved({ active: () => true }) },
};

/** This device could not keep the last change to the saved games. */
export const SavedGamesFailed: Story = {
  args: { bookmarks: saved({ active: () => true, failed: () => true }) },
};

/** A game with several modes: each mode has its own finished games. */
export const ByMode: Story = {
  render: (args) => <ModedHistory history={args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByTestId('history-mode-connect-four-pop')
    );
    await expect(
      await canvas.findByText('No finished games yet')
    ).toBeVisible();
  },
};

/** Secondary destinations have their own menu without filters or records. */
export const HistoryMenu: Story = {
  args: { ...Archive.args },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByTestId('history-menu'));
    await expect(await canvas.findByText('Weekly standings')).toBeVisible();
    await expect(canvas.queryByTestId('game-history-records')).toBeNull();
  },
};
