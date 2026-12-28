import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import { withShippedModeration } from '@product/moderation-client/moderation-story.example';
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
import { SearchUserResultRow } from './search-user-result-row';

const RESULTS = [
  storyResult('10', 'jordan'),
  storyResult('02', 'jordan_plays'),
  storyResult('13', 'jordana'),
  storyResult('11', 'jordy', { synced: false }),
  storyResult('14', 'jorge_m'),
  storyResult('15', 'jorn_k'),
  storyResult('16', 'jory'),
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

/** New visitors can search for people, games and puzzles. */
export const Idle: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByText('Play a game or find a friend')
    ).toBeVisible();
    await expect(canvas.getByText(/try “puzzle”/)).toBeVisible();
  },
};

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
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Clear recent searches' })
    );
    await expect(args.onClearRecent).toHaveBeenCalledOnce();
  },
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
 * one that is pending (a Request pending tag) as the same small outlined pill as
 * Add friend. The panel sits on the search field's inset. On a desktop a
 * column beside it shows how to find people, followed by pending friend
 * requests. A phone has a Friend requests entry with a count under the field.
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

/** An app without friends: each person found is their face and username alone. */
export const ResultsWithoutFriends: Story = {
  args: {
    query: 'jor',
    search: { ...IDLE, results: RESULTS },
    renderUserRow: (user, query) => (
      <SearchUserResultRow user={user} query={query} />
    ),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('@jordana')).toBeVisible();
    await expect(
      canvas.queryByRole('button', { name: 'Add friend' })
    ).toBeNull();
  },
};

/** Nobody matched: a short heading and a next step, with the query still editable. */
export const NoResults: Story = { args: { query: 'zzz' } };

/**
 * Offline with nobody on this device: search needs a connection, and says
 * the search will run once the connection returns.
 */
export const Offline: Story = {
  args: { query: 'jor', search: { ...IDLE, needsConnection: true } },
  play: async ({ canvasElement }) => {
    const heading = await within(canvasElement).findByText(
      'Connect to search for people'
    );
    await expect(heading.closest('[role="status"]')).toBeVisible();
  },
};

/** Only people search needs the network when the game is already here. */
export const OfflineWithGame: Story = {
  args: { query: 'puzzle', search: { ...IDLE, needsConnection: true } },
  render: (args) => (
    <SearchScreenView
      query={args.query}
      recentQueries={args.recentQueries}
      search={args.search}
      renderUserRow={args.renderUserRow}
      onQueryChange={args.onQueryChange}
      onSelectRecent={args.onSelectRecent}
      onClearRecent={args.onClearRecent}
      games={
        <Collection scope="topic" title="Games">
          <Entry behavior="open" title="Sokoban puzzle" run={fn()} />
        </Collection>
      }
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByRole('button', { name: 'Sokoban puzzle' })
    ).toBeVisible();
    await expect(
      canvas.getByText('Connect to search for people.')
    ).toBeVisible();
    await expect(canvas.queryByText('Connect to search for people')).toBeNull();
  },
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
      canvas.queryByText(/Connect to search for people/)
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
 * sit in the desktop column below how to find people (each with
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
