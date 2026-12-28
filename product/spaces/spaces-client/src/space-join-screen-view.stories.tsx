import { games } from '@product/game-ui-client/testing/examples/game-ids';
import { Handles } from '@product/test-ids-shared/handles';
import { createSignal } from 'solid-js';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { SpaceJoinScreenView } from './space-join-screen-view';
import { FRIEND_SPACE, JOINED_SPACE, LONG_SPACE } from './spaces-story.example';

const meta = {
  id: 'screens-space-join',
  title: 'Screens/Space/Enter and leave/Join space',
  component: SpaceJoinScreenView,
  tags: ['autodocs'],
  parameters: {
    appRouter: true,
    controls: { exclude: ['space'] },
  },
  args: {
    title: JOINED_SPACE.title,
    status: 'live',
    connection: 'ready',
    needsConnection: false,
    space: JOINED_SPACE,
    canLeave: false,
    joinPending: false,
    joinDisabled: false,
    onJoin: fn(() => Promise.resolve()),
    onLeave: fn(),
    onBackToSpaces: fn(),
    onRetry: fn(() => Promise.resolve()),
  },
} satisfies Meta<typeof SpaceJoinScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

/**
 * A live space with guests: what it is playing, who hosts, who is there,
 * what joining leads to, and Join.
 */
export const Live: Story = {
  args: {
    space: { ...JOINED_SPACE, gameTitle: 'Chess', gameId: games.chess },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const title = await canvas.findByRole('heading', {
      name: JOINED_SPACE.title,
    });
    const badge = canvas.getByText('Live').getBoundingClientRect();
    const heading = title.getBoundingClientRect();
    await expect(badge.top).toBeGreaterThan(heading.bottom);
  },
};

/** A live space with only its host in it: one person here, still Join. */
export const LiveNoGuests: Story = {
  args: { title: FRIEND_SPACE.title, space: FRIEND_SPACE },
};

/** The host's connection is still being checked: no Join until it is known. */
export const CheckingHost: Story = { args: { connection: 'loading' } };

/** The live room has answered while the invitation details are still arriving. */
export const LoadingInvitation: Story = {
  args: { space: null },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('Loading invitation…')).toBeVisible();
    await expect(canvas.getByTestId(Handles.spaceJoin)).toBeEnabled();
  },
};

/** An earlier join was not confirmed: Join offers to check again. */
export const JoinNotConfirmed: Story = {
  args: { joinPending: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const title = await canvas.findByRole('heading', {
      name: JOINED_SPACE.title,
    });
    const action = canvas.getByTestId(Handles.spaceJoin);
    await expect(title.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      action.getBoundingClientRect().top
    );
  },
};

/** Joining was tried without a connection: said plainly above the space. */
export const JoinNeedsConnection: Story = {
  args: { needsConnection: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const back = await canvas.findByRole('button', { name: 'Back to Spaces' });
    await expect(back).toHaveAttribute('data-variant', 'outline');
    const join = canvas.getByTestId(Handles.spaceJoin);
    await expect(join).toHaveAttribute('data-variant', 'solid');
    await expect(join).toHaveTextContent('Reconnect and join');
  },
};

/**
 * When the device cannot look up the invitation, Try again comes first
 * and Back to Spaces remains available.
 */
export const Offline: Story = {
  args: {
    status: 'offline',
    connection: 'offline',
    needsConnection: true,
    space: null,
    title: null,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const back = await canvas.findByRole('button', { name: 'Back to Spaces' });
    await expect(back).toHaveAttribute('data-variant', 'outline');
    const retry = canvas.getByTestId(Handles.spaceJoinRetry);
    await expect(retry).toHaveAttribute('data-variant', 'solid');
    await expect(retry.getBoundingClientRect().right).toBeLessThanOrEqual(
      back.getBoundingClientRect().left
    );
  },
};

/**
 * The host is away: the card says they can return when the host is back,
 * and a person on the list may still leave it.
 */
export const HostOffline: Story = {
  args: { connection: 'host-offline', canLeave: true },
};

/**
 * The host is away and the viewer is not on its list: the card says when
 * they can join, and the only way on is back to Spaces.
 */
export const HostOfflineNotOnList: Story = {
  args: { connection: 'host-offline', canLeave: false },
};

/** Still reading the space from this device or the server. */
export const Loading: Story = {
  args: { status: 'loading', space: null, title: null },
};

/** Not the host's friend nor added: told so, never a dead Join. */
export const Unavailable: Story = {
  args: { status: 'unavailable', space: null, title: null },
};

/** The server answered and there is no such space. */
export const Missing: Story = {
  args: { status: 'missing', space: null, title: null },
};

/** Long titles and names truncate on the card and in the breadcrumb. */
export const LongContent: Story = {
  args: { title: LONG_SPACE.title, space: LONG_SPACE },
};

/** Pressing Join runs the join and shows its progress in place. */
export const Join: Story = {
  render: (args) => {
    const [joined, setJoined] = createSignal(false);
    return (
      <SpaceJoinScreenView
        title={args.title}
        status={args.status}
        connection={args.connection}
        needsConnection={args.needsConnection}
        canLeave={args.canLeave}
        joinPending={args.joinPending}
        joinDisabled={args.joinDisabled}
        onLeave={args.onLeave}
        onBackToSpaces={args.onBackToSpaces}
        onRetry={args.onRetry}
        space={
          joined() && args.space
            ? { ...args.space, badge: 'current' }
            : args.space
        }
        onJoin={async () => {
          await args.onJoin();
          setJoined(true);
        }}
      />
    );
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const statusRow = async (text: string) => {
      const label = await canvas.findByText(text);
      const row = label.closest('[data-component="Badge"]')?.parentElement;
      if (!row) throw new Error('Missing invitation status row');
      const { x, width } = row.getBoundingClientRect();
      return { x, width };
    };
    const live = await statusRow('Live');
    await userEvent.click(await canvas.findByTestId(Handles.spaceJoin));
    await expect(args.onJoin).toHaveBeenCalledTimes(1);
    await expect(await statusRow('Current')).toEqual(live);
  },
};

const pressBackToSpaces: NonNullable<Story['play']> = async ({
  args,
  canvasElement,
}) => {
  const canvas = within(canvasElement);
  await userEvent.click(
    await canvas.findByRole('button', { name: 'Back to Spaces' })
  );
  await expect(args.onBackToSpaces).toHaveBeenCalledTimes(1);
};

/** J10: offline, the bar's Back to Spaces leaves for the lobby. */
export const OfflineBack: Story = {
  args: { ...Offline.args },
  play: pressBackToSpaces,
};

/** J10: a space that can't be joined, the bar's Back to Spaces leaves. */
export const UnavailableBack: Story = {
  args: { ...Unavailable.args },
  play: pressBackToSpaces,
};

/** J10: a dead link, the bar's Back to Spaces leaves. */
export const MissingBack: Story = {
  args: { ...Missing.args },
  play: pressBackToSpaces,
};
