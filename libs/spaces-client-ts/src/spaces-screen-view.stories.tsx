import { withShippedModeration } from '@libs/moderation-client-ts/moderation-story.example';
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
 * friends' spaces, from filling up to "No one else here", each "Join". Every
 * space wears its own mark (its colour and initial), the host's face is
 * secondary, and every row has the same anatomy: name, host and guests,
 * with what pressing it does at its trailing edge.
 */
export const Populated: Story = {};

/** Local data has not answered yet: one activity indicator, never "No spaces yet". */
export const Loading: Story = {
  args: { status: 'loading', hostedCount: 0, spaces: [] },
};

/** The lobby has answered with nothing: the empty state offers to start one. */
export const Empty: Story = { args: { hostedCount: 0, spaces: [] } };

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

/** A long name gets two lines; a long host name ends in an ellipsis. */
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
  const menuId = SpaceCardTestIds.menu(space.spaceId);
  const exitId =
    exit === 'stop'
      ? SpaceCardTestIds.stop(space.spaceId)
      : SpaceCardTestIds.leave(space.spaceId);
  const trigger = await waitFor(() => {
    const found = canvas.queryByTestId(menuId) ?? canvas.queryByTestId(exitId);
    if (found === null) throw new Error('card actions not rendered yet');
    return found;
  });
  if (trigger.getAttribute('data-testid') !== menuId) {
    await expect(trigger).toBeVisible();
    return;
  }
  await userEvent.click(trigger);
  const body = within(canvasElement.ownerDocument.body);
  await expect(
    await body.findByRole('menuitem', {
      name: exit === 'stop' ? 'Stop space' : 'Leave space',
    })
  ).toBeVisible();
}

/**
 * The host's quick actions on a space they host: on a phone the row's "…"
 * menu opens with Copy link, Rename and Stop space; a wide screen shows
 * them as the card's footer.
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
