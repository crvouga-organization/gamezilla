import { createSignal } from 'solid-js';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import {
  face,
  ONLINE_NOW,
  ONLINE_NOW_SCREEN,
  onlineEntry,
} from './online-now.example';
import { OnlineNowScreenView } from './online-now-screen-view';

const MANY_NAMES = [
  'amara_o',
  'BenjiMoves',
  'chess_cat_42',
  'dmitri.v',
  'eloise_r',
  'farhan_plays',
  'GretaG',
  'hiro_tanaka',
  'ines_m',
  'JonasBoard',
  'kalinda_w',
  'leo_rossi',
  'mei_lin',
  'nadia_k',
  'oskar_p',
  'priya_s',
  'quentin_d',
  'rosa_alvarez',
  'sven_n',
  'tamsin_j',
  'umar_f',
  'valentina_c',
  'wendell_b',
  'xiu_zhang',
] as const;

const BUSY_HOUR = [
  ...ONLINE_NOW,
  ...MANY_NAMES.map((name, index) =>
    onlineEntry(20 + index, name, {
      avatarConfig: face(index % 2 === 0 ? 'personas' : 'lorelei', name),
      ...(index % 3 === 0
        ? { place: 'space', activity: 'playing', game: 'Checkers' }
        : index % 3 === 1
          ? {
              kind: 'synthetic',
              syntheticUserId: `5447c5be-a070-49ca-8c97-${String(index).padStart(12, '0')}`,
              place: 'spaces',
            }
          : { place: 'profile' }),
    })
  ),
];

const SYNTHETIC_ONLY = ONLINE_NOW.filter((entry) => entry.kind === 'synthetic');

const meta = {
  id: 'screens-admin-online-now',
  title: 'Screens/Admin/Online now',
  component: OnlineNowScreenView,
  tags: ['autodocs'],
  parameters: {
    appRouter: true,
    controls: { exclude: ['denial', 'entries'] },
  },
  args: ONLINE_NOW_SCREEN,
  render: (args) => {
    const [search, setSearch] = createSignal(args.search);
    const [filter, setFilter] = createSignal(args.filter);
    const entries = () =>
      args.entries?.filter(
        (entry) =>
          filter() === 'everyone' ||
          (filter() === 'people'
            ? entry.kind === 'person'
            : entry.kind === 'synthetic')
      );
    return (
      <OnlineNowScreenView
        denial={args.denial}
        loading={args.loading}
        failed={args.failed}
        asOfMs={args.asOfMs}
        canWatch={args.canWatch}
        onWatch={args.onWatch}
        onRetry={args.onRetry}
        entries={entries()}
        search={search()}
        filter={filter()}
        onSearchChange={(value) => {
          setSearch(value);
          args.onSearchChange(value);
        }}
        onFilterChange={(value) => {
          setFilter(value);
          args.onFilterChange(value);
        }}
      />
    );
  },
} satisfies Meta<typeof OnlineNowScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

/**
 * An operator who may watch: the summary line counts who is online now and
 * what they are doing, then people and Synthetic Users in one table, sorted
 * by name, each row opening a live view.
 */
export const Populated: Story = {};

/** A viewer who may not watch live: the same table, rows do not open. */
export const ViewOnly: Story = { args: { canWatch: false } };

/** Showing only people online now: Synthetic Users are hidden. */
export const PeopleOnly: Story = {
  args: {
    filter: 'people',
    entries: BUSY_HOUR,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const count = await canvas.findByText(/^20 people online now/);
    await expect(count).toBeVisible();
  },
};

/** Showing only Synthetic Users online now: people are hidden. */
export const SyntheticUsersOnly: Story = {
  args: {
    filter: 'synthetic',
    entries: BUSY_HOUR,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const count = await canvas.findByText(/^12 Synthetic Users online now/);
    await expect(count).toBeVisible();
  },
};

/** A search by name narrows the rows as it is typed and says how many match. */
export const Searched: Story = {
  args: { entries: BUSY_HOUR, search: 'a' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const count = await canvas.findByText('21 of 32 online now match “a”');
    await expect(count).toBeVisible();
  },
};

/** A search nobody matches says so and how to get everyone back. */
export const SearchedNobody: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const search = await canvas.findByLabelText('Find someone online now');
    await userEvent.type(search, 'zebra');
    await userEvent.tab();
    const empty = await canvas.findByText('Nobody online now matches “zebra”');
    await expect(empty).toBeVisible();
    const count = await canvas.findByText('0 of 8 online now match “zebra”');
    await expect(count).toBeVisible();
  },
};

/** Nobody is online now: the table says so and what will appear. */
export const Empty: Story = { args: { entries: [] } };

/**
 * Showing only people while none are online: the empty state names the
 * filter and offers "Show everyone" as its next step.
 */
export const NoPeopleOnline: Story = {
  args: { filter: 'people', entries: SYNTHETIC_ONLY },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const empty = await canvas.findByText('No people are online now');
    await expect(empty).toBeVisible();
    await expect(
      await canvas.findByRole('button', { name: 'Show everyone' })
    ).toBeVisible();
  },
};

/** "Show everyone" from the empty people filter brings the Synthetic Users back. */
export const NoPeopleOnlineShowEveryone: Story = {
  args: { filter: 'people', entries: SYNTHETIC_ONLY },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Show everyone' })
    );
    await waitFor(() =>
      expect(canvas.queryByText('No people are online now')).toBeNull()
    );
  },
};

/** One person online now: the summary line counts in the singular. */
export const OneOnline: Story = {
  args: { entries: ONLINE_NOW.slice(0, 1) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const count = await canvas.findByText(
      /^1 online now: 1 person, 0 Synthetic Users/
    );
    await expect(count).toBeVisible();
  },
};

/** Who is online now is still being read. */
export const Loading: Story = { args: { loading: true, entries: undefined } };

/** A reread is under way: the list stays, the header says it is updating. */
export const Refreshing: Story = { args: { loading: true } };

/** Who is online now could not be read; its own retry asks again. */
export const Failed: Story = { args: { failed: true, entries: undefined } };

/**
 * A later read failed: the last list stays under a retry that says the list
 * is no longer updating and when it was read.
 */
export const FailedKeepsList: Story = { args: { failed: true } };

/** Long usernames and game names wrap instead of breaking rows. */
export const LongContent: Story = {
  args: {
    entries: [
      onlineEntry(9, 'the_grand_strategist_of_rainy_tuesday_evenings', {
        avatarConfig: face('thumbs', 'a7c31e90d2b4'),
        place: 'space',
        activity: 'looking',
        game: 'Battleship: Salvo with extended fleets and fog of war',
      }),
      ...ONLINE_NOW,
    ],
  },
};

/** Someone online whose account has no username yet: the row says Unnamed. */
export const Unnamed: Story = {
  args: { entries: [onlineEntry(9, ''), ...ONLINE_NOW] },
};

/** A busy hour: dozens online now, the table runs long and keeps its header. */
export const ManyOnline: Story = {
  args: {
    entries: BUSY_HOUR,
  },
};

/** A person without permission: the denial replaces the screen. */
export const Denied: Story = {
  args: {
    entries: undefined,
    denial: {
      subject: 'permission',
      title: 'This page is for our team',
      body: 'Everything else in the app is still open to you.',
      dataSet: { testid: 'observatory-denied', reason: 'not_granted' },
    },
  },
};
