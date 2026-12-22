import { withShippedModeration } from '@libs/moderation-client-ts/moderation-story.example';
import type { GameFound } from '@libs/spaces-client-ts/game-search';
import { games } from '@pkgs/game-ui-client-ts/testing/examples/game-ids';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { SearchScreenView } from './search-screen-view';
import {
  StoryRequestsAside,
  StoryRequestsEntry,
  StorySuggestions,
  StoryUserRow,
  storyResult,
} from './search-screen-view.example';

const RESULTS = [
  storyResult('10', 'jordan'),
  storyResult('02', 'jordan_plays'),
  storyResult('13', 'jordana'),
  storyResult('11', 'jordy', { synced: false }),
  storyResult('14', 'jorge_m'),
  storyResult('15', 'jorn_k'),
  storyResult('16', 'jory'),
];

const CHESS_FOUND: readonly GameFound[] = [
  {
    game: {
      id: games.chess,
      name: 'Chess',
      alsoCalled: '',
      kinds: ['computer', 'person', 'puzzle'],
    },
    starts: 'computer',
  },
];

const IDLE = {
  searching: false,
  needsConnection: false,
  failed: false,
  results: [],
};

const meta = {
  id: 'screens-search-people',
  title: 'Screens/Search/Search',
  component: SearchScreenView,
  tags: ['autodocs'],
  decorators: [withShippedModeration],
  parameters: {
    appRouter: true,
    controls: { exclude: ['search', 'denial', 'renderUserRow', 'aside'] },
  },
  args: {
    query: '',
    recentQueries: [],
    search: IDLE,
    renderUserRow: (user, query) => <StoryUserRow user={user} query={query} />,
    onQueryChange: fn(),
    onSelectRecent: fn(),
    onClearRecent: fn(),
    onRetry: fn(),
  },
} satisfies Meta<typeof SearchScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Nothing typed and no history: an invitation to find people. */
export const Idle: Story = {};

/** Nothing typed, with people the friends sub suggests under the invitation. */
export const IdleWithSuggestions: Story = {
  render: (args) => (
    <SearchScreenView
      query={args.query}
      recentQueries={args.recentQueries}
      search={args.search}
      denial={args.denial}
      renderUserRow={args.renderUserRow}
      aside={args.aside}
      requests={args.requests}
      onQueryChange={args.onQueryChange}
      onSelectRecent={args.onSelectRecent}
      onClearRecent={args.onClearRecent}
      suggestions={<StorySuggestions />}
    />
  ),
};

/** Recent searches first, then the people suggested. */
export const RecentWithSuggestions: Story = {
  args: { recentQueries: ['jordan', 'morgan'] },
  render: (args) => (
    <SearchScreenView
      query={args.query}
      recentQueries={args.recentQueries}
      search={args.search}
      denial={args.denial}
      renderUserRow={args.renderUserRow}
      aside={args.aside}
      requests={args.requests}
      onQueryChange={args.onQueryChange}
      onSelectRecent={args.onSelectRecent}
      onClearRecent={args.onClearRecent}
      suggestions={<StorySuggestions />}
    />
  ),
};

/** Nothing typed: recent searches, each one tap from running again. */
export const RecentSearches: Story = {
  args: { recentQueries: ['jordan', 'morgan', 'robin_42'] },
};

/** Typing, or waiting on the answer: one activity indicator. */
export const Searching: Story = {
  args: { query: 'jor', search: { ...IDLE, searching: true } },
};

/**
 * People whose username starts with the query, in one panel: each face, and
 * the typed "jor" emphasised where it matched in each handle
 * (a profile not yet on this device shows its initials). Each row ends on
 * one shared edge: a Friends tag, Accept / Decline for one who asked to be
 * friends (an Asked you tag under the name), and Cancel request for
 * one that is out (a Request sent tag) as the same small outlined pill as
 * Add friend. The panel sits on the search field's inset. On a desktop a
 * column beside it holds the friend requests waiting (filled by the friends
 * sub) over how finding people works; a phone has them as a Friend requests
 * entry with their count under the field.
 */
export const Results: Story = {
  args: { query: 'jor', search: { ...IDLE, results: RESULTS } },
  render: (args) => (
    <SearchScreenView
      query={args.query}
      recentQueries={args.recentQueries}
      search={args.search}
      denial={args.denial}
      renderUserRow={args.renderUserRow}
      suggestions={args.suggestions}
      onQueryChange={args.onQueryChange}
      onSelectRecent={args.onSelectRecent}
      onClearRecent={args.onClearRecent}
      aside={<StoryRequestsAside />}
      requests={<StoryRequestsEntry />}
    />
  ),
};

/** Nobody matched: a short heading and a next step, with the query still editable. */
export const NoResults: Story = { args: { query: 'zzz' } };

/** A game by that name comes before people, one press from playing it. */
export const GameFoundFirst: Story = {
  args: {
    query: 'che',
    games: CHESS_FOUND,
    onPlayGame: fn(),
    search: { ...IDLE, results: [storyResult('17', 'chelsea')] },
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', {
        name: 'Find a person to play Chess',
      })
    );
    await expect(args.onPlayGame).toHaveBeenCalledWith(games.chess, 'person');
  },
};

/** The game answers the search, so nobody by that name is only a note. */
export const GameFoundAndNobody: Story = {
  args: { query: 'Chess', games: CHESS_FOUND, onPlayGame: fn() },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByText('No people by that name.')
    ).toBeVisible();
    await expect(canvas.queryByText('No people found')).not.toBeInTheDocument();
  },
};

/**
 * Offline with nobody on this device: search needs a connection, and says
 * the search will run once the connection returns.
 */
export const Offline: Story = {
  args: { query: 'jor', search: { ...IDLE, needsConnection: true } },
};

/** Offline, people already on this device are shown, with a caution. */
export const OfflineWithLocalResults: Story = {
  args: {
    query: 'jor',
    search: { ...IDLE, needsConnection: true, results: RESULTS.slice(0, 1) },
  },
};

/** The server could not answer: offers Try again when online search fails. */
export const Failed: Story = {
  args: {
    query: 'jor',
    search: { ...IDLE, failed: true },
    onRetry: fn(),
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Try again' })
    );
    await expect(args.onRetry).toHaveBeenCalledOnce();
  },
};

/** A long query stays in its field; the empty heading stays short on a phone. */
export const LongQuery: Story = {
  args: { query: 'a_really_long_username_that_keeps_going_and_going' },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole('searchbox', { name: 'Search games and people' })
    ).toHaveValue(args.query);
    await expect(
      canvas.getByText('No people found', { exact: true })
    ).toBeVisible();
    await expect(
      canvas.queryByText(`No people found for “${args.query}”`)
    ).not.toBeInTheDocument();
  },
};

/** A guest may not search people: the sign-in way forward, once they type. */
export const Denied: Story = {
  args: {
    query: 'jor',
    denial: {
      subject: 'friends',
      title: 'Sign in to search for people',
      body: 'Find friends by username once you have an account.',
      action: { label: 'Sign in', onPress: fn() },
      dataSet: { testid: 'search-denied', reason: 'requires_account' },
    },
  },
};

/** A recent search runs again when pressed. */
export const SelectRecent: Story = {
  args: { recentQueries: ['jordan', 'morgan'] },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByText('morgan'));
    await expect(args.onSelectRecent).toHaveBeenCalledWith('morgan');
  },
};

/** The search quota pauses only search; it never claims the device is offline. */
export const RateLimited: Story = {
  args: { query: 'jor', search: { ...IDLE, rateLimited: true } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('search-rate-limited')).toBeVisible();
    await expect(canvas.queryByText(/No people found/)).not.toBeInTheDocument();
    await expect(
      canvas.queryByText('Search needs a connection')
    ).not.toBeInTheDocument();
  },
};

/** Cached matches remain usable while the server asks this search to wait. */
export const RateLimitedWithLocalResults: Story = {
  args: {
    query: 'jor',
    search: { ...IDLE, rateLimited: true, results: RESULTS.slice(0, 1) },
  },
};

/**
 * Nothing typed while people have asked to be friends: the requests waiting
 * sit in the desktop column over how finding people works (each with
 * Accept on its row), and as the Friend requests entry under the field on
 * a phone.
 */
export const IdleWithFriendRequests: Story = {
  args: { recentQueries: ['jordan', 'morgan'] },
  render: (args) => (
    <SearchScreenView
      query={args.query}
      recentQueries={args.recentQueries}
      search={args.search}
      denial={args.denial}
      renderUserRow={args.renderUserRow}
      suggestions={args.suggestions}
      onQueryChange={args.onQueryChange}
      onSelectRecent={args.onSelectRecent}
      onClearRecent={args.onClearRecent}
      aside={<StoryRequestsAside />}
      requests={<StoryRequestsEntry />}
    />
  ),
};

/**
 * Mobile shell with a minimized live space docked above the tab bar and an
 * iPhone bottom safe-area inset: scrollable results reach the dock cleanly
 * with zero extra bottom safe-area gap and 16px horizontal pill alignment.
 */
export const WithMinimizedSpace: Story = {
  args: { recentQueries: ['jordan', 'morgan'] },
  parameters: { minimizedSpace: 'live', safeArea: 'iphone' },
  render: (args) => (
    <SearchScreenView
      query={args.query}
      recentQueries={args.recentQueries}
      search={args.search}
      denial={args.denial}
      renderUserRow={args.renderUserRow}
      aside={args.aside}
      requests={args.requests}
      onQueryChange={args.onQueryChange}
      onSelectRecent={args.onSelectRecent}
      onClearRecent={args.onClearRecent}
      suggestions={<StorySuggestions />}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const pill = await canvas.findByTestId('space-miniplayer');
    await expect(pill).toBeVisible();
    if (canvasElement.ownerDocument.documentElement.clientWidth < 768) {
      await expect(pill.getBoundingClientRect().left).toBeGreaterThanOrEqual(
        16
      );
      for (const safeBody of canvasElement.querySelectorAll(
        '[data-tab-viewport] .safeBottom'
      )) {
        await expect(getComputedStyle(safeBody).paddingBottom).toBe('0px');
      }
    }
  },
};

/** Another letter was typed: the last people found stay while the search runs again. */
export const SearchingAgain: Story = {
  args: {
    query: 'jord',
    search: { ...IDLE, searching: true, results: RESULTS },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('search-loading')).toBeInTheDocument();
    await expect(await canvas.findByText('ana')).toBeVisible();
  },
};

/** The last search did not go through: people found earlier stay, with Try again. */
export const FailedKeepsResults: Story = {
  args: {
    query: 'jor',
    search: { ...IDLE, failed: true, results: RESULTS.slice(0, 3) },
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Try again' })
    );
    await expect(args.onRetry).toHaveBeenCalledOnce();
  },
};
