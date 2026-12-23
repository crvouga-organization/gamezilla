import { withShippedModeration } from '@libs/moderation-client-ts/moderation-story.example';
import {
  type QuickPlayGame,
  QuickPlayGamesContext,
} from '@libs/quick-play-client-ts/quick-play-games';
import { QuickPlayShelfView } from '@libs/quick-play-client-ts/quick-play-shelf-view';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import type { SpaceCardData } from '@pkgs/collab-ui-client-ts/space-directory';
import { SpaceCardTestIds } from '@pkgs/collab-ui-client-ts/testing/examples';
import { games } from '@pkgs/game-ui-client-ts/testing/examples/game-ids';
import { Alert } from '@pkgs/ui-semantic-client-ts/semantic-state';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { RecommendedSpacesView } from './recommended-spaces-section';
import { SpacesScreenView } from './spaces-screen-view';
import {
  ARCHIVED_SPACES,
  FRIEND_SPACE,
  HOSTED_SPACE,
  JOINED_SPACE,
  LOBBY_SPACES,
  LONG_SPACE,
  RECOMMENDED_SPACES,
  SECOND_HOSTED_SPACE,
  STOPPED_SPACES,
} from './spaces-story.example';
import { StoppedSpacesView } from './stopped-spaces-section';

const VERSUS = ['computer', 'person'] as const;
const VERSUS_AND_PUZZLES = ['computer', 'person', 'puzzle'] as const;
const ALONE = ['puzzle'] as const;
const STORY_GAMES: readonly QuickPlayGame[] = [
  { id: games.chess, name: 'Chess', kinds: VERSUS_AND_PUZZLES },
  { id: games.connectFour, name: 'Connect Four', kinds: VERSUS },
  { id: games.battleship, name: 'Battleship', kinds: VERSUS },
  { id: games.hearts, name: 'Hearts', kinds: VERSUS },
  { id: games.wordTiles, name: 'Word Tiles', kinds: VERSUS_AND_PUZZLES },
  { id: games.quoridor, name: 'Quoridor', kinds: VERSUS },
  { id: games.pong, name: 'Pong', kinds: VERSUS },
  { id: games.lightCycles, name: 'Light Cycles', kinds: VERSUS },
  { id: games.sokoban, name: 'Sokoban', kinds: ALONE },
  { id: games.numberlink, name: 'Numberlink', kinds: ALONE },
].map((game) => ({ ...game, alsoCalled: '' }));

function StoryShelf() {
  return (
    <QuickPlayGamesContext value={() => STORY_GAMES}>
      <QuickPlayShelfView onPlay={fn()} />
    </QuickPlayGamesContext>
  );
}

const STORY_NOW_MS = 1_700_000_000_000;
const minutesAgo = (minutes: number): string =>
  new Date(STORY_NOW_MS - minutes * 60_000).toISOString();

const PLAYING = [
  { gameTitle: 'Chess', gameId: games.chess },
  { gameTitle: 'Numberlink', gameId: games.numberlink },
  { gameTitle: 'Chess', gameId: games.chess },
  { gameTitle: 'Connect Four', gameId: games.connectFour },
  { gameTitle: 'Word Tiles', gameId: games.wordTiles },
] as const;

const STORY_LOBBY_SPACES: readonly SpaceCardData[] = LOBBY_SPACES.map(
  (space, index) => ({
    ...space,
    ...PLAYING[index],
    startedAt: minutesAgo((index + 1) * 12),
    canStop: space.hostedByViewer,
    canRename: space.hostedByViewer,
    canLeave: !space.hostedByViewer && index === 2,
  })
);

function withLobbyActions(
  spaces: readonly SpaceCardData[]
): readonly SpaceCardData[] {
  return spaces.map((space) => ({
    ...space,
    canStop: space.hostedByViewer,
    canRename: space.hostedByViewer,
    canLeave: !space.hostedByViewer && space.viewerId !== undefined,
  }));
}

const meta = {
  id: 'screens-spaces-home',
  title: 'Screens/Space/Enter and leave/Spaces home',
  component: SpacesScreenView,
  tags: ['autodocs'],
  decorators: [withShippedModeration],
  parameters: {
    appRouter: true,
    controls: { exclude: ['spaces', 'notice', 'cardActions'] },
  },
  args: {
    status: 'ready',
    hostedCount: 2,
    spaces: STORY_LOBBY_SPACES,
    onStartSpace: fn(() => Promise.resolve()),
    onOpenSpace: fn(),
    cardActions: {
      onStop: fn(),
      onLeave: fn(),
      onRename: fn(),
      onCopyLink: fn(() => Promise.resolve()),
    },
  },
} satisfies Meta<typeof SpacesScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

/**
 * An active person's lobby: under "Hosting 2 spaces" the one open here
 * and their other (both "Open"), then under "Shared with you" four
 * friends' spaces, from filling up to "No one else here", each "Join".
 * Every space reads the same on a phone row and a desktop card: its name
 * with what pressing it does, whose it is and what is being played, then
 * who is there and since when. A space the viewer hosts does not repeat
 * "Hosted by you" under "Hosting".
 */
export const Populated: Story = {};

/** Local data has not answered yet: one activity indicator, never "No spaces yet". */
export const Loading: Story = {
  args: { status: 'loading', hostedCount: 0, spaces: [] },
};

/**
 * The lobby has answered with nothing: what a space is for, that shared
 * spaces arrive here too, and New space to start one.
 */
export const Empty: Story = { args: { hostedCount: 0, spaces: [] } };

/**
 * A newcomer's home: every game first, one press from a board, then the empty
 * list saying where spaces will show up.
 */
export const NewcomerHome: Story = {
  args: { hostedCount: 0, spaces: [] },
  render: (args) => (
    <SpacesScreenView
      status={args.status}
      hostedCount={args.hostedCount}
      spaces={args.spaces}
      onStartSpace={args.onStartSpace}
      onOpenSpace={args.onOpenSpace}
      cardActions={args.cardActions}
      play={<StoryShelf />}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const play = await canvas.findByRole('button', {
      name: 'Play Chess against the computer',
    });
    const empty = await canvas.findByText('No spaces yet');
    await expect(play.getBoundingClientRect().bottom).toBeLessThan(
      empty.getBoundingClientRect().top
    );
  },
};

/** Someone who already plays: the same games, then the spaces they left open. */
export const HomeWithGames: Story = {
  render: (args) => (
    <SpacesScreenView
      status={args.status}
      hostedCount={args.hostedCount}
      spaces={args.spaces}
      onStartSpace={args.onStartSpace}
      onOpenSpace={args.onOpenSpace}
      cardActions={args.cardActions}
      play={<StoryShelf />}
    />
  ),
};

/** Nobody has let strangers find their space: the way on is to pick a game. */
export const NothingToDiscover: Story = {
  args: { hostedCount: 0, spaces: [] },
  render: (args) => (
    <SpacesScreenView
      status={args.status}
      hostedCount={args.hostedCount}
      spaces={args.spaces}
      onStartSpace={args.onStartSpace}
      onOpenSpace={args.onOpenSpace}
      cardActions={args.cardActions}
      recommended={
        <RecommendedSpacesView
          spaces={[]}
          onJoinSpace={fn()}
          onPickGame={fn()}
        />
      }
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('tab', { name: /Discover/ }));
    await expect(
      await canvas.findByRole('button', { name: 'Pick a game' })
    ).toBeVisible();
  },
};

/**
 * Spaces to join but none hosted: no "Hosting" group, only "Shared with
 * you"; a lone card spans the row on a wide screen.
 */
export const JoinableOnly: Story = {
  args: { hostedCount: 0, spaces: withLobbyActions([JOINED_SPACE]) },
};

/** Hosting more than one space (kept after paid access ended). */
export const HostingSeveral: Story = {
  args: {
    hostedCount: 2,
    spaces: withLobbyActions([HOSTED_SPACE, SECOND_HOSTED_SPACE, LONG_SPACE]),
  },
};

/**
 * Stopped spaces are never deleted: the host switches to the "Stopped" tab
 * to review them on demand.
 */
export const WithStoppedSpaces: Story = {
  render: (args) => (
    <SpacesScreenView
      status={args.status}
      hostedCount={args.hostedCount}
      spaces={args.spaces}
      notice={args.notice}
      recommended={args.recommended}
      onStartSpace={args.onStartSpace}
      onOpenSpace={args.onOpenSpace}
      cardActions={args.cardActions}
      stoppedCount={STOPPED_SPACES.length}
      stopped={<StoppedSpacesView spaces={STOPPED_SPACES} onOpenSpace={fn()} />}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const tab = await canvas.findByRole('tab', {
      name: /Stopped/,
    });
    await expect(tab).toHaveAttribute('aria-selected', 'false');
    await userEvent.click(tab);
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    await expect(await canvas.findByText('Chess with Robin')).toBeVisible();
  },
};

/** The archive scrolls between the filters and the creation action. */
export const LongArchive: Story = {
  args: {
    spaces: [],
    hostedCount: 0,
    stoppedCount: ARCHIVED_SPACES.length,
  },
  render: (args) => (
    <SpacesScreenView
      status={args.status}
      hostedCount={args.hostedCount}
      spaces={args.spaces}
      notice={args.notice}
      onStartSpace={args.onStartSpace}
      onOpenSpace={args.onOpenSpace}
      cardActions={args.cardActions}
      stoppedCount={args.stoppedCount}
      recommended={<RecommendedSpacesView spaces={[]} onJoinSpace={fn()} />}
      stopped={
        <StoppedSpacesView
          spaces={ARCHIVED_SPACES}
          onOpenSpace={args.onOpenSpace}
        />
      }
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const start = await canvas.findByTestId(Handles.spaceStart);
    await userEvent.click(await canvas.findByRole('tab', { name: /Discover/ }));
    await expect(
      await canvas.findByText('Nothing to discover yet')
    ).toBeVisible();
    await userEvent.click(canvas.getByRole('tab', { name: /Stopped/ }));
    const archiveEnd = ARCHIVED_SPACES.at(-1);
    if (!archiveEnd) throw new Error('Expected an archive');
    const last = await canvas.findByTestId(
      Handles.spaceLobbyCard(archiveEnd.spaceId)
    );
    const scroller = last.closest('[data-component="ScreenBodyScrollView"]');
    if (!scroller) throw new Error('Missing archive scroller');
    await expect(canvas.getByTestId(Handles.spaceStart)).toBe(start);
    const tabs = canvas.getByRole('tablist');
    await waitFor(async () => {
      scroller.scrollTop = scroller.scrollHeight;
      const bounds = scroller.getBoundingClientRect();
      await expect(bounds.top).toBeGreaterThan(
        tabs.getBoundingClientRect().bottom
      );
      await expect(last.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        bounds.bottom + 1
      );
      if (start.closest('[data-mode="compact"]')) {
        await expect(bounds.bottom).toBeLessThanOrEqual(
          start.getBoundingClientRect().top
        );
      }
    });
  },
};

/**
 * A long name gets two lines; a long host name ends in an ellipsis, and the
 * line of faces under it keeps its place.
 */
export const LongContent: Story = {
  args: {
    hostedCount: 0,
    spaces: withLobbyActions([LONG_SPACE, JOINED_SPACE]),
  },
};

/** A refused create / end / leave floats over the lobby, naming the way to retry. */
export const WithRefusedChange: Story = {
  render: (args) => (
    <SpacesScreenView
      status={args.status}
      hostedCount={args.hostedCount}
      spaces={args.spaces}
      stopped={args.stopped}
      recommended={args.recommended}
      onStartSpace={args.onStartSpace}
      onOpenSpace={args.onOpenSpace}
      cardActions={args.cardActions}
      notice={
        <Alert severity="error">
          Your space couldn't be started. Press New space to try again.
        </Alert>
      }
    />
  ),
};

/** Pressing a card opens that space; the header action starts a new one. */
export const OpenAndCreate: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByTestId(Handles.spaceCard('robin_42'))
    );
    await expect(args.onOpenSpace).toHaveBeenCalledWith(FRIEND_SPACE.spaceId);
    await userEvent.click(await canvas.findByTestId(Handles.spaceStart));
    await expect(args.onStartSpace).toHaveBeenCalled();
  },
};

/**
 * Every space has stopped: "No spaces yet" still offers New space, and the
 * stopped ones stay folded away under it.
 */
export const EmptyWithStoppedSpaces: Story = {
  args: { hostedCount: 0, spaces: [] },
  render: (args) => (
    <SpacesScreenView
      status={args.status}
      hostedCount={args.hostedCount}
      spaces={args.spaces}
      notice={args.notice}
      recommended={args.recommended}
      onStartSpace={args.onStartSpace}
      onOpenSpace={args.onOpenSpace}
      cardActions={args.cardActions}
      stopped={<StoppedSpacesView spaces={STOPPED_SPACES} onOpenSpace={fn()} />}
    />
  ),
};

/**
 * Spaces worth joining below the viewer's own: each says why it is
 * recommended (friends inside, a friend hosts, nearby, shared games,
 * active now) with its own Join.
 */
export const WithRecommendedSpaces: Story = {
  args: {
    hostedCount: 1,
    spaces: withLobbyActions([HOSTED_SPACE, FRIEND_SPACE]),
  },
  render: (args) => (
    <SpacesScreenView
      status={args.status}
      hostedCount={args.hostedCount}
      spaces={args.spaces}
      stopped={args.stopped}
      notice={args.notice}
      onStartSpace={args.onStartSpace}
      onOpenSpace={args.onOpenSpace}
      cardActions={args.cardActions}
      recommended={
        <RecommendedSpacesView spaces={RECOMMENDED_SPACES} onJoinSpace={fn()} />
      }
    />
  ),
};

/** A first visit with nothing of their own: recommendations under "No spaces yet". */
export const EmptyWithRecommendedSpaces: Story = {
  args: { hostedCount: 0, spaces: [] },
  render: (args) => (
    <SpacesScreenView
      status={args.status}
      hostedCount={args.hostedCount}
      spaces={args.spaces}
      stopped={args.stopped}
      notice={args.notice}
      onStartSpace={args.onStartSpace}
      onOpenSpace={args.onOpenSpace}
      cardActions={args.cardActions}
      recommended={
        <RecommendedSpacesView
          spaces={RECOMMENDED_SPACES.slice(0, 3)}
          onJoinSpace={fn()}
        />
      }
    />
  ),
};

async function openCardActions(
  canvasElement: HTMLElement,
  space: SpaceCardData,
  exit: 'stop' | 'leave'
): Promise<void> {
  const canvas = within(canvasElement);
  await userEvent.click(
    await canvas.findByTestId(SpaceCardTestIds.menu(space.spaceId))
  );
  const body = within(canvasElement.ownerDocument.body);
  await expect(
    await body.findByRole('menuitem', {
      name: exit === 'stop' ? 'Stop space' : 'Leave space',
    })
  ).toBeVisible();
  await expect(
    await body.findByRole('menuitem', { name: 'Copy link' })
  ).toBeVisible();
}

/**
 * The host's quick actions on a space they host, the same on a phone row
 * and a desktop card: the "more" menu opens with Copy link, Rename and Stop
 * space, so nothing destructive sits beside Open.
 */
export const HostCardActions: Story = {
  play: async ({ canvasElement }) => {
    const hosted = STORY_LOBBY_SPACES[0];
    if (hosted === undefined) throw new Error('lobby fixture is empty');
    await openCardActions(canvasElement, hosted, 'stop');
  },
};

/**
 * A guest's quick actions on a space they are in: Copy link and Leave
 * space, never Rename or Stop.
 */
export const GuestCardActions: Story = {
  play: async ({ canvasElement }) => {
    const joined = STORY_LOBBY_SPACES[2];
    if (joined === undefined) throw new Error('lobby fixture is short');
    await openCardActions(canvasElement, joined, 'leave');
  },
};

/** A slow creation can be completed deterministically by opening the existing space. */
export const CreatingSpace: Story = {
  args: { hostedCount: 0, spaces: [FRIEND_SPACE] },
  render: (args) => {
    const request = Promise.withResolvers<void>();
    return (
      <SpacesScreenView
        status={args.status}
        hostedCount={args.hostedCount}
        spaces={args.spaces}
        stopped={args.stopped}
        notice={args.notice}
        recommended={args.recommended}
        cardActions={args.cardActions}
        onStartSpace={() => request.promise}
        onOpenSpace={() => request.resolve()}
      />
    );
  },
};

/**
 * Spaces home with a live space docked above the bottom tab bar and an iPhone
 * safe-area inset: the footer action and docked pill share the 16px column.
 */
export const WithMinimizedSpace: Story = {
  parameters: { minimizedSpace: 'live', safeArea: 'iphone' },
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

/**
 * The Discover tab with spaces to find: each says why it is suggested and
 * has its own Join, apart from the viewer's own spaces.
 */
export const DiscoverSpaces: Story = {
  ...WithRecommendedSpaces,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const tab = await canvas.findByRole('tab', { name: /Discover/ });
    await userEvent.click(tab);
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    await expect(await canvas.findByText('Hearts on Thursdays')).toBeVisible();
  },
};

const SHARED_SPACES = STORY_LOBBY_SPACES.filter(
  (space) => !space.hostedByViewer
);
const MORE_SPACES = [
  { title: 'Lunch break hearts', gameTitle: 'Hearts', gameId: games.hearts },
  { title: 'Numberlink sprint', ...PLAYING[1] },
  { title: 'Late night chess', ...PLAYING[0] },
  { title: 'Family game hour', ...PLAYING[3] },
  { title: 'Office ladder', gameTitle: 'Pong', gameId: games.pong },
  { title: 'Puzzle warm-up', gameTitle: 'Sokoban', gameId: games.sokoban },
  { title: 'Sunday tournament', ...PLAYING[0] },
  { title: 'Beginners’ table', ...PLAYING[3] },
  { title: 'Rematch room', gameTitle: 'Battleship', gameId: games.battleship },
  { title: 'Word tiles duel', ...PLAYING[4] },
  {
    title: 'Light Cycles arena',
    gameTitle: 'Light Cycles',
    gameId: games.lightCycles,
  },
  { title: 'Study break', gameTitle: 'Quoridor', gameId: games.quoridor },
] as const;

const MANY_SPACES: readonly SpaceCardData[] = [
  ...STORY_LOBBY_SPACES,
  ...MORE_SPACES.flatMap((playing, index) => {
    const like = SHARED_SPACES[index % SHARED_SPACES.length];
    return like === undefined
      ? []
      : [
          {
            ...like,
            ...playing,
            spaceId: `5bace000-0000-4000-8000-0000000002${String(index).padStart(2, '0')}`,
            startedAt: minutesAgo((index + 7) * 12),
          },
        ];
  }),
];

/**
 * A regular with many friends' spaces: the list scrolls under the tabs, the
 * viewer's own spaces stay first, and New space stays in reach.
 */
export const ManySpaces: Story = {
  args: { spaces: MANY_SPACES },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const cards = await canvas.findAllByRole('button', {
      name: /^(Open|Join) space /,
    });
    await expect(cards).toHaveLength(MANY_SPACES.length);
    await expect(canvas.getByTestId(Handles.spaceStart)).toBeVisible();
  },
};
