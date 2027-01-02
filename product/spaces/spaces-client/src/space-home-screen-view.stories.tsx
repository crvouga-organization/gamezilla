import { useTimers } from '@platform/clock-client/solid';
import { advanceStoryTime } from '@platform/ui-semantic-client/testing/examples';
import { ResumeGame } from '@product/game-ui-client/return-to-game';
import {
  expectSpaceBarActions,
  SPACE_STORY_VIEWPOINT_MATRIX,
} from '@product/space-ui-client/testing/examples/space-story-globals';
import {
  type SpaceStoryViewpoint,
  spaceStoryViewpointOf,
} from '@product/space-ui-client/testing/examples/space-story-viewpoint';
import type { SpacePerson as SpaceShellPerson } from '@product/space-ui-client/visit';
import { Handles } from '@product/test-ids-shared/handles';
import type { ComponentProps } from 'solid-js';
import { createSignal, onCleanup } from 'solid-js';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { SpaceHomeScreenView } from './space-home-screen-view';
import { SpaceOfferProvider } from './space-offer-context';
import {
  STORY_SPACE_CHROME,
  StorySpaceViewpoint,
} from './space-screen-chrome-story.example';
import {
  AVERY,
  CASEY,
  JORDAN,
  LAUNCHER_MODES,
  MORGAN,
  PLAYBOT,
  RILEY,
  ROBIN,
  SAM,
  TAYLOR,
} from './spaces-story.example';

type HomeArgs = ComponentProps<typeof SpaceHomeScreenView>;
type HomeFrame = Omit<
  ComponentProps<typeof StorySpaceViewpoint>,
  'viewpoint' | 'children'
>;
type HomeContext = { readonly globals: Readonly<Record<string, unknown>> };

const HOST_ONLY: readonly SpaceShellPerson[] = [
  { id: AVERY.id, kind: 'person', name: AVERY.name, host: true, you: true },
];

const FULL_ROOM: readonly SpaceShellPerson[] = [
  ...HOST_ONLY,
  ...[JORDAN, MORGAN, ROBIN, SAM, CASEY, RILEY, TAYLOR].map(
    (person): SpaceShellPerson => ({
      id: person.id,
      kind: 'person',
      name: person.name,
    })
  ),
  { id: PLAYBOT.id, kind: 'bot', name: PLAYBOT.name },
];

function home(args: HomeArgs, { globals }: HomeContext, frame: HomeFrame = {}) {
  const viewpoint = spaceStoryViewpointOf(globals);
  return (
    <StorySpaceViewpoint
      status={frame.status}
      title={frame.title}
      activity={frame.activity}
      people={frame.people}
      hostOffline={frame.hostOffline}
      controllerAbsent={frame.controllerAbsent}
      spaceName={frame.spaceName}
      onMinimize={frame.onMinimize}
      viewpoint={viewpoint}
    >
      <SpaceHomeScreenView
        offline={args.offline ?? !viewpoint.online}
        modes={args.modes}
        roleKnown={args.roleKnown}
        opening={args.opening}
        onSelectMode={args.onSelectMode}
        onPrepareMode={args.onPrepareMode}
        can={viewpoint.can}
      />
    </StorySpaceViewpoint>
  );
}

function homeHeading(viewpoint: SpaceStoryViewpoint): RegExp {
  if (viewpoint.paused) return /^Waiting to reconnect$/;
  if (viewpoint.following && viewpoint.can.chooseGame)
    return /^Watching mode selection$/;
  return viewpoint.can.chooseGame ? /^Choose a mode$/ : /is choosing a mode$/;
}

function ReturnToGameOffer() {
  return (
    <ResumeGame scope="space" required={false} kind="custom" onReturn={fn()} />
  );
}

const meta = {
  id: 'screens-space-home',
  title: 'Screens/Space/Space home/Home',
  component: SpaceHomeScreenView,
  tags: ['autodocs'],
  parameters: { appRouter: true, controls: { exclude: ['modes', 'can'] } },
  args: {
    modes: LAUNCHER_MODES,
    can: spaceStoryViewpointOf({}).can,
    onSelectMode: fn(),
  },
  render: (args, context) => home(args, context),
} satisfies Meta<typeof SpaceHomeScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

const HOST = { spaceViewpoint: 'host' } as const;

/** The host's space root before a mode is picked. */
export const HostChoosing: Story = { globals: HOST };

/** The space root across host, guest, mirroring, and offline viewpoints. */
export const Viewpoint: Story = {
  parameters: {
    spaceMatrix: SPACE_STORY_VIEWPOINT_MATRIX,
  },
  play: async ({ canvasElement, globals }) => {
    const viewpoint = spaceStoryViewpointOf(globals);
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByRole('heading', { name: homeHeading(viewpoint) })
    ).toBeVisible();
    await expectSpaceBarActions(canvasElement, viewpoint);
    const play = within(await canvas.findByRole('region', { name: 'Play' }));
    for (const button of play.getAllByRole('button')) {
      if (viewpoint.can.chooseGame && !viewpoint.readOnly) {
        await expect(button).toBeEnabled();
        await expect(button).not.toHaveAttribute('aria-disabled', 'true');
      } else {
        await expect(button).toHaveAttribute('aria-disabled', 'true');
      }
    }
  },
};

const LONG_SPACE_NAME =
  'Friday game night with the whole family and friends from out of town';

/** A long space name leaves the mode launcher layout untouched. */
export const LongName: Story = {
  render: (args, context) =>
    home(args, context, { spaceName: LONG_SPACE_NAME }),
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByTestId(Handles.spaceTitle)
    ).toHaveTextContent(LONG_SPACE_NAME);
  },
};

/** Guests see the host is choosing a mode and read-only mode choices. */
export const GuestWaiting: Story = { globals: { spaceViewpoint: 'guest' } };

/** Pressing a mode as host opens that mode for the space. */
export const SelectMode: Story = {
  globals: HOST,
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByTestId(Handles.spaceMode('vs-bot'))
    );
    await expect(args.onSelectMode).toHaveBeenCalledWith('vs-bot');
  },
};

/** Who is here is the top bar's first button, at every width. */
export const OpenPeople: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByTestId(Handles.spaceMembersButton)
    );
    await expect(STORY_SPACE_CHROME.onMembers).toHaveBeenCalled();
  },
};

/** The host opens the space settings from the bar. */
export const OpenSettings: Story = {
  globals: HOST,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByTestId(Handles.spaceSettings));
    await expect(STORY_SPACE_CHROME.onSettings).toHaveBeenCalled();
  },
};

/** The host alone sees every available mode and can invite from the bar. */
export const HostAlone: Story = {
  globals: HOST,
  render: (args, context) => home(args, context, { people: HOST_ONLY }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const play = await canvas.findByRole('region', { name: 'Play' });
    await expect(
      within(play).getByTestId(Handles.spaceMode('vs-bot'))
    ).toBeVisible();
  },
};

/** A mode keeps its spot and shows a spinner while its bundle loads. */
export const OpeningMode: Story = {
  globals: HOST,
  args: { opening: 'multiplayer' },
  play: async ({ canvasElement }) => {
    const tile = await within(canvasElement).findByTestId(
      Handles.spaceMode('multiplayer')
    );
    await expect(tile).toHaveAttribute('aria-busy', 'true');
    await expect(tile).toHaveAccessibleName(/Find a match/);
    await expect(tile.querySelector('[data-activity-indicator]')).toBeVisible();
  },
};

/** Alone, the host opens People in one press from the first screen. */
export const InviteWhenAlone: Story = {
  globals: HOST,
  render: (args, context) => home(args, context, { people: HOST_ONLY }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByTestId(Handles.spaceMembersButton)
    );
    await expect(STORY_SPACE_CHROME.onMembers).toHaveBeenCalled();
  },
};

/** A full space still shows the same compact mode launcher. */
export const ManyPeople: Story = {
  render: (args, context) => home(args, context, { people: FULL_ROOM }),
};

/** A guest whose host dropped off sees the reconnect notice. */
export const GuestHostOffline: Story = {
  globals: { spaceViewpoint: 'guestHostOffline' },
  render: (args, context) => home(args, context, { people: [] }),
};

/** Screen readers announce a new arrival without another toolbar button. */
export const WithActivity: Story = {
  render: (args, context) =>
    home(args, context, {
      activity: {
        id: 'joined-jordan',
        text: 'jordan_plays joined',
        event: 'arrived',
      },
    }),
};

/** The space is still being reached: its own bar over a loading stage. */
export const Loading: Story = {
  render: (args, context) => home(args, context, { status: 'loading' }),
};

/** Unfinished game offer sits at the top of the space root above the modes. */
export const WithReturnToGame: Story = {
  render: (args, context) => (
    <SpaceOfferProvider offer={ReturnToGameOffer}>
      {home(args, context)}
    </SpaceOfferProvider>
  ),
};

export const FirstGuestVisits: Story = {
  globals: HOST,
  render: (args, context) => {
    const timers = useTimers();
    const [people, setPeople] = createSignal(HOST_ONLY);
    const join = timers.setTimeout(() => setPeople(FULL_ROOM.slice(0, 2)), 600);
    const leave = timers.setTimeout(() => setPeople(HOST_ONLY), 1200);
    onCleanup(() => {
      timers.clearTimeout(join);
      timers.clearTimeout(leave);
    });
    return home(args, context, {
      get people() {
        return people();
      },
    });
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const invite = () => canvas.findByTestId(Handles.spaceMembersButton);
    await expect(await invite()).toBeVisible();
    const top = async () =>
      (await canvas.findByTestId(Handles.spaceModes)).getBoundingClientRect()
        .top;
    const before = await top();
    advanceStoryTime(canvasElement, 600);
    await expect(
      await canvas.findByRole('button', { name: 'People, 2 in this space' })
    ).toBeVisible();
    await expect(await top()).toBe(before);
    advanceStoryTime(canvasElement, 600);
    await expect(await invite()).toBeVisible();
    await expect(await top()).toBe(before);
  },
};
