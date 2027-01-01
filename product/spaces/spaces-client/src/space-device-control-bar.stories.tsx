import { useTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { advanceStoryTime } from '@platform/ui-semantic-client/testing/examples';
import { SPACE_STORY_VIEWPOINT_MATRIX } from '@product/space-ui-client/testing/examples/space-story-globals';
import { spaceStoryViewpointOf } from '@product/space-ui-client/testing/examples/space-story-viewpoint';
import type { JSX } from '@solidjs/web';
import { createSignal } from 'solid-js';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { type SessionArgs, SessionStory } from './session-story.example';
import { SpaceControlSession } from './space-device-control-bar';
import { SpaceHomeScreenView } from './space-home-screen-view';
import { StorySpaceViewpoint } from './space-screen-chrome-story.example';
import { LAUNCHER_GAMES, MORGAN } from './spaces-story.example';

function TransitionStory(props: {
  session: SessionArgs;
  readonly event: 'return' | 'handoff' | 'sync';
  readonly stage?: JSX.Element;
}) {
  const timers = useTimers();
  const [changed, setChanged] = createSignal(false);
  createSteadyEffect(
    () => props.event,
    () => {
      const timer = timers.setTimeout(() => setChanged(true), 600);
      return () => timers.clearTimeout(timer);
    }
  );
  return (
    <SessionStory
      session={props.session}
      following={
        props.event === 'sync' || (props.event === 'handoff' && changed())
      }
      hostOffline={props.event === 'return' && !changed()}
      {...(props.event === 'sync'
        ? { checking: !changed(), controllerAbsent: changed() }
        : {})}
      stage={props.stage}
    />
  );
}

const meta = {
  id: 'screens-space-device-control',
  title: 'Screens/Space/Space home/Several devices',
  component: SpaceControlSession,
  tags: ['autodocs'],
  parameters: { appRouter: true },
  args: {
    runsRoom: true,
    following: true,
    online: true,
    onTakeControl: fn(),
    children: null,
  },
  render: (args) => <SessionStory session={args} />,
} satisfies Meta<typeof SpaceControlSession>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Another device plays; this one watches and may take over. */
export const Following: Story = {};

/** This device plays, with another one connected. */
export const InControl: Story = { args: { following: false } };

export const HostOneDevice: Story = {
  args: { following: false },
  render: (args) => <SessionStory session={args} singleDevice />,
};
export const ControllerDisconnected: Story = {
  args: { controllerAbsent: true },
};
export const HostOfflineSolo: Story = {
  args: { following: false, online: false },
};
/** Work offline is on: a phone has room for the mark, not for its words. */
export const HostWorksOffline: Story = {
  args: { following: false, online: false },
  parameters: { table: { connection: 'chosen-offline' } },
};
export const GuestSpectating: Story = { args: { runsRoom: false } };
export const GuestInControl: Story = {
  args: { runsRoom: false, following: false },
};
export const GuestOffline: Story = {
  args: { runsRoom: false, following: false, online: false },
};
export const GuestMirrorOffline: Story = {
  args: { runsRoom: false, online: false },
};
export const GuestCheckingHost: Story = {
  args: { runsRoom: false, following: false, checking: true },
};
/** The service is out of reach: the mark stands beside the spinner. */
export const GuestOutOfReach: Story = {
  args: { runsRoom: false, following: false, online: false, checking: true },
};
/** A spectator still catching up: a spinner in the bar, no toast. */
export const GuestMirrorSyncing: Story = {
  args: { runsRoom: false, checking: true },
};
export const GuestHostOffline: Story = {
  args: { runsRoom: false, following: false, hostOffline: true },
};
export const GuestMirrorHostOffline: Story = {
  args: { runsRoom: false, hostOffline: true },
};
export const GuestHostMirrorOnly: Story = {
  args: { runsRoom: false, following: false, hostWaiting: true },
};
export const GuestDisconnected: Story = {
  args: { following: false, offlineGuests: MORGAN.name },
};
export const OtherGuestDisconnected: Story = {
  args: { runsRoom: false, following: false, offlineGuests: MORGAN.name },
};

export const HostReturns: Story = {
  args: { runsRoom: false },
  render: (args) => <TransitionStory session={args} event="return" />,
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement.ownerDocument.body).findByText(
        /avery is offline/
      )
    ).toBeVisible();
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole('button', { name: 'People in this space' })
    ).toBeVisible();
    advanceStoryTime(canvasElement, 600);
    await expect(
      await within(canvasElement.ownerDocument.body).findByText(
        'Reconnected to the space.'
      )
    ).toBeVisible();
    await expect(
      canvas.getByRole('button', { name: 'People, 3 in this space' })
    ).toHaveTextContent(/3/);
  },
};

export const ControlMovedElsewhere: Story = {
  render: (args) => <TransitionStory session={args} event="handoff" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByTestId('space-device-control-status')
    ).toBeEmptyDOMElement();
    advanceStoryTime(canvasElement, 600);
    await expect(
      await within(canvasElement.ownerDocument.body).findByText(
        'Control moved to another device.'
      )
    ).toBeVisible();
    await waitFor(() =>
      expect(canvas.queryByRole('button', { name: 'Stop space' })).toBeNull()
    );
  },
};

function HistoryPage() {
  return (
    <section>
      <h2 class="text textTitle">Game history</h2>
      <p class="text textBody">Finished games stay here for everyone.</p>
    </section>
  );
}

/** Control moves away while a page is open; the page stays where it is. */
export const ControlMovedOverAPage: Story = {
  render: (args) => (
    <TransitionStory session={args} event="handoff" stage={<HistoryPage />} />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByRole('heading', { name: 'Game history' })
    ).toBeVisible();
    await expect(canvas.queryByTestId('space-use-this-device')).toBeNull();
    advanceStoryTime(canvasElement, 600);
    await expect(
      await canvas.findByTestId('space-use-this-device')
    ).toBeVisible();
  },
};

export const GuestReturns: Story = {
  args: { following: false },
  render: (args) => (
    <SessionStory
      session={args}
      activity={{ id: 'back', text: 'morgan is back', event: 'back' }}
    />
  ),
};

/** Taking over is on its way. */
export const Switching: Story = { args: { pending: true } };

/** Taking over did not go through: why, beside the button to try again. */
export const SwitchFailed: Story = { args: { failed: true } };

/** Offline, taking over waits for the connection. */
export const Offline: Story = { args: { online: false } };

/** Use this device takes control. */
export const TakeControl: Story = {
  render: (args) => {
    const [following, setFollowing] = createSignal(true);
    return (
      <SessionStory
        session={args}
        following={following()}
        onTakeControl={() => {
          args.onTakeControl();
          setFollowing(false);
        }}
      />
    );
  },
  play: async ({ args, canvasElement }) => {
    await userEvent.click(
      await within(canvasElement.ownerDocument.body).findByRole('button', {
        name: 'Take over on this device',
      })
    );
    await expect(args.onTakeControl).toHaveBeenCalled();
    await expect(
      await within(canvasElement.ownerDocument.body).findByText(
        'Control moved here.'
      )
    ).toBeVisible();
    advanceStoryTime(canvasElement, 5000);
    const body = within(canvasElement.ownerDocument.body);
    await waitFor(() =>
      expect(body.queryByText('Control moved here.')).toBeNull()
    );
  },
};

/**
 * The device bar from the toolbar's viewpoint: one story per person and
 * device, so each reads the same space the way that device does.
 */
export const Viewpoint: Story = {
  parameters: {
    spaceMatrix: SPACE_STORY_VIEWPOINT_MATRIX,
  },
  render: (_args, { globals }) => {
    const viewpoint = spaceStoryViewpointOf(globals);
    return (
      <StorySpaceViewpoint viewpoint={viewpoint}>
        <SpaceHomeScreenView
          games={LAUNCHER_GAMES}
          can={viewpoint.can}
          onSelectGame={() => undefined}
        />
      </StorySpaceViewpoint>
    );
  },
  play: async ({ canvasElement, globals }) => {
    const viewpoint = spaceStoryViewpointOf(globals);
    const stop = within(canvasElement).queryByRole('button', {
      name: 'Stop space',
    });
    if (!viewpoint.runsRoom) await expect(stop).toBeNull();
    else await expect(stop).toBeEnabled();
  },
};

/** Opened while another device holds control: Spectating shows from the start and keeps its height once synced. */
export const OpenedWhileAnotherDeviceControls: Story = {
  render: (args) => (
    <TransitionStory session={args} event="sync" stage={<HistoryPage />} />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const takeOver = await canvas.findByTestId('space-use-this-device');
    await expect(takeOver).toBeDisabled();
    advanceStoryTime(canvasElement, 600);
    await waitFor(() => expect(takeOver).toBeEnabled());
    await expect(
      await canvas.findByText('Your other device is disconnected.')
    ).toBeVisible();
  },
};
