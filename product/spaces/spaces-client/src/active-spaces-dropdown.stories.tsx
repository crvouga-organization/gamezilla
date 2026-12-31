import { Identity } from '@platform/ui-semantic-client/semantic-identity';
import type { JSX } from '@solidjs/web';
import { For } from 'solid-js';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { ActiveSpaceSheetRowView } from './active-space-sheet-row';
import { LiveSpaces } from './active-spaces';
import { MiniplayerSpaceSummaryView } from './miniplayer-space-summary';
import { SpaceStopOrLeaveButtonView } from './space-stop-or-leave-button';
import { SpacesScreenView } from './spaces-screen-view';
import {
  FRIEND_SPACE,
  HOSTED_SPACE,
  JOINED_SPACE,
  LOBBY_SPACES,
  LONG_SPACE,
} from './spaces-story.example';
import { useSpaceActionTargets } from './use-space-display-title';

type LiveSpaceRow = {
  readonly spaceId: string;
  readonly title: string;
  readonly hostName: string;
  readonly peopleCount: number | null;
  readonly canStop: boolean;
};

const LIVE_SPACES: readonly LiveSpaceRow[] = [
  {
    spaceId: HOSTED_SPACE.spaceId,
    title: HOSTED_SPACE.title,
    hostName: 'avery',
    peopleCount: 3,
    canStop: true,
  },
  {
    spaceId: JOINED_SPACE.spaceId,
    title: JOINED_SPACE.title,
    hostName: 'sam',
    peopleCount: 8,
    canStop: false,
  },
  {
    spaceId: FRIEND_SPACE.spaceId,
    title: FRIEND_SPACE.title,
    hostName: 'robin_42',
    peopleCount: null,
    canStop: false,
  },
  {
    spaceId: LONG_SPACE.spaceId,
    title: LONG_SPACE.title,
    hostName: 'a_really_long_username_that_goes',
    peopleCount: 2,
    canStop: false,
  },
];

type StoryArgs = {
  readonly spaces: readonly LiveSpaceRow[];
  readonly onStop: (spaceId: string) => void;
  readonly onLeave: (spaceId: string) => void;
};

function LiveSpacesSelection(props: StoryArgs): JSX.Element {
  const targets = useSpaceActionTargets(() => props.spaces);
  return (
    <LiveSpaces
      count={props.spaces.length}
      choices={(close) => (
        <For each={props.spaces}>
          {(space) => (
            <ActiveSpaceSheetRowView
              spaceId={space.spaceId}
              onOpen={close}
              summary={
                <MiniplayerSpaceSummaryView
                  spaceId={space.spaceId}
                  title={space.title}
                  host={<Identity purpose="guest" name={space.hostName} />}
                  peopleCount={space.peopleCount}
                />
              }
              exit={
                <SpaceStopOrLeaveButtonView
                  canStop={space.canStop}
                  target={targets().get(space.spaceId)}
                  onPress={() =>
                    space.canStop
                      ? props.onStop(space.spaceId)
                      : props.onLeave(space.spaceId)
                  }
                />
              }
            />
          )}
        </For>
      )}
    />
  );
}

function LiveSpacesOverLobby(props: StoryArgs): JSX.Element {
  return (
    <>
      <SpacesScreenView
        status="ready"
        hostedCount={2}
        spaces={LOBBY_SPACES}
        onStartSpace={fn(() => Promise.resolve())}
        onOpenSpace={fn()}
        onPlayNow={fn()}
      />
      <LiveSpacesSelection
        spaces={props.spaces}
        onLeave={props.onLeave}
        onStop={props.onStop}
      />
    </>
  );
}

const meta = {
  id: 'screens-space-live-spaces',
  title: 'Screens/Space/Enter and leave/Live spaces',
  component: LiveSpaces,
  tags: ['autodocs'],
  parameters: { appRouter: true, controls: { exclude: ['spaces'] } },
  args: { spaces: LIVE_SPACES, onStop: fn(), onLeave: fn() },
  render: (args) => (
    <LiveSpacesOverLobby
      spaces={args.spaces}
      onStop={args.onStop}
      onLeave={args.onLeave}
    />
  ),
} satisfies Meta<StoryArgs>;
export default meta;
type Story = StoryObj<StoryArgs>;

/** Several spaces minimized at once: one pill counts them instead of naming one. */
export const Pill: Story = {};

/**
 * The pill opens the live spaces: each with its mark, name, host and how
 * many are there (no number for a space this device has stepped out of),
 * Stop on the one the viewer hosts and Leave on the others.
 */
export const Open: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Show your 4 live spaces' })
    );
    const body = within(canvasElement.ownerDocument.body);
    await expect(
      await body.findByRole('button', { name: `Stop ${HOSTED_SPACE.title}` })
    ).toBeVisible();
    await expect(body.getAllByRole('button', { name: /^Leave / })).toHaveLength(
      3
    );
    for (const space of [JOINED_SPACE, FRIEND_SPACE, LONG_SPACE]) {
      await expect(
        body.getByRole('button', { name: `Leave ${space.title}` })
      ).toHaveTextContent('Leave');
    }
  },
};

/** Leave on a guest's row asks to leave that space. */
export const LeaveFromList: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Show your 4 live spaces' })
    );
    const body = within(canvasElement.ownerDocument.body);
    const leave = await body.findByRole('button', {
      name: `Leave ${JOINED_SPACE.title}`,
    });
    await userEvent.click(leave);
    await expect(args.onLeave).toHaveBeenCalledWith(JOINED_SPACE.spaceId);
    await expect(args.onStop).not.toHaveBeenCalled();
  },
};
