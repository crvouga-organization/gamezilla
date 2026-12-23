import { Handles } from '@product/test-ids-shared/handles';
import { useTimers } from '@platform/clock-client/solid';
import { ResumeGame } from '@platform/game-ui-client/return-to-game';
import {
  expectSpaceBarActions,
  SPACE_STORY_VIEWPOINT_MATRIX,
} from '@platform/space-ui-client/testing/examples/space-story-globals';
import {
  type SpaceStoryViewpoint,
  spaceStoryViewpointOf,
} from '@platform/space-ui-client/testing/examples/space-story-viewpoint';
import type { SpacePerson as SpaceShellPerson } from '@platform/space-ui-client/visit';
import { advanceStoryTime } from '@platform/ui-semantic-client/testing/examples';
import type { ComponentProps } from 'solid-js';
import { createSignal, onCleanup } from 'solid-js';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import {
  encodeSpaceActionKey,
  SPACE_HOME_INVITE_TEST_ID,
} from './space-home-actions';
import { SpaceHomeScreenView } from './space-home-screen-view';
import { SpaceOfferProvider } from './space-offer-context';
import {
  STORY_SPACE_CHROME,
  StorySpaceViewpoint,
} from './space-screen-chrome-story.example';

type HomeArgs = ComponentProps<typeof SpaceHomeScreenView>;
type HomeFrame = Omit<
  ComponentProps<typeof StorySpaceViewpoint>,
  'viewpoint' | 'children'
>;
type HomeContext = { readonly globals: Readonly<Record<string, unknown>> };

import {
  AVERY,
  CASEY,
  JORDAN,
  LAUNCHER_GAMES,
  launcherKey,
  MORGAN,
  PLAYBOT,
  RILEY,
  ROBIN,
  SAM,
  TAYLOR,
} from './spaces-story.example';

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
        games={args.games}
        roleKnown={args.roleKnown}
        onSelectGame={args.onSelectGame}
        recentActionKeys={args.recentActionKeys}
        onSelectAction={args.onSelectAction}
        can={viewpoint.can}
      />
    </StorySpaceViewpoint>
  );
}

function homeHeading(viewpoint: SpaceStoryViewpoint): RegExp {
  if (viewpoint.paused) return /^Waiting to reconnect$/;
  if (viewpoint.following && viewpoint.can.chooseGame)
    return /^Watching game selection$/;
  return viewpoint.can.chooseGame ? /^Pick a game$/ : /is choosing a game$/;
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
  parameters: { appRouter: true, controls: { exclude: ['games', 'can'] } },
  args: {
    games: LAUNCHER_GAMES,
    can: spaceStoryViewpointOf({}).can,
    onSelectGame: fn(),
  },
  render: (args, context) => home(args, context),
} satisfies Meta<typeof SpaceHomeScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

const HOST = { spaceViewpoint: 'host' } as const;

/**
 * The host's space before a game is picked, as the product wires it: the
 * catalogue's `Templates/Space/SpaceLauncher` (the stage template with the launcher) over
 * the space's own chrome and the registered games.
 */
export const HostChoosing: Story = { globals: HOST };

/**
 * The same space from the toolbar's viewpoint: the host picks, a guest
 * waits, a device that follows another watches, and an offline host
 * leaves everyone waiting to reconnect.
 */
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
    const shelf = within(await canvas.findByRole('region', { name: 'Games' }));
    for (const game of shelf.getAllByRole('button')) {
      if (viewpoint.can.chooseGame && !viewpoint.readOnly) {
        await expect(game).toBeEnabled();
        await expect(game).not.toHaveAttribute('aria-disabled', 'true');
      } else {
        await expect(game).toHaveAttribute('aria-disabled', 'true');
        await expect(game).not.toHaveAttribute('aria-pressed');
      }
    }
    const shortcuts = canvas.queryByRole('region', { name: 'Play now' });
    if (!viewpoint.can.chooseGame) await expect(shortcuts).toBeNull();
    else if (!viewpoint.online) {
      await expect(shortcuts).toBeVisible();
      await expect(shortcuts).not.toHaveTextContent(
        /Find a match|With friends/
      );
    }
  },
};

const LONG_SPACE_NAME =
  'Friday game night with the whole family and friends from out of town';

/**
 * A long space name changes nothing on screen: away from a game the bar
 * keeps the name for screen readers only, so the launcher looks exactly as
 * it does for a short name.
 */
export const LongName: Story = {
  render: (args, context) =>
    home(args, context, { spaceName: LONG_SPACE_NAME }),
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByTestId(Handles.spaceTitle)
    ).toHaveTextContent(LONG_SPACE_NAME);
  },
};

/**
 * Someone who cannot pick sees that the host is choosing and, above the
 * games, that only the host starts one.
 */
export const GuestWaiting: Story = { globals: { spaceViewpoint: 'guest' } };

/** Pressing a game as host selects it for the whole space. */
export const SelectGame: Story = {
  globals: HOST,
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByTestId(Handles.gameMenu(launcherKey('Hearts')))
    );
    await expect(args.onSelectGame).toHaveBeenCalledWith(launcherKey('Hearts'));
  },
};

/** J6: who is here is the top bar's first button, at every width. */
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

/**
 * The host alone in their space: "Pick a game", every game fitted to one
 * person, and a line under the title that says nobody else is here yet and
 * offers to invite people.
 */
export const HostAlone: Story = {
  globals: HOST,
  render: (args, context) => home(args, context, { people: HOST_ONLY }),
};

/** Alone, the host reaches the space link in one press from the first screen. */
export const InviteWhenAlone: Story = {
  globals: HOST,
  render: (args, context) => home(args, context, { people: HOST_ONLY }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('Just you so far.')).toBeVisible();
    await userEvent.click(await canvas.findByTestId(SPACE_HOME_INVITE_TEST_ID));
    await expect(STORY_SPACE_CHROME.onShare).toHaveBeenCalled();
  },
};

/**
 * A full space (eight people and a bot): games that seat fewer than are
 * here say the rest watch, and the quick actions find opponents.
 */
export const ManyPeople: Story = {
  render: (args, context) => home(args, context, { people: FULL_ROOM }),
};

/** What the host played lately leads the quick actions, two at most. */
export const WithHistory: Story = {
  args: {
    recentActionKeys: [
      encodeSpaceActionKey(launcherKey('Hearts'), 'vs-human'),
      encodeSpaceActionKey(launcherKey('Chess'), 'vs-bot'),
      encodeSpaceActionKey(launcherKey('Numberlink'), 'puzzle-library'),
    ],
  },
};

/** A guest whose host has dropped off: the notice says the space will reconnect. */
export const GuestHostOffline: Story = {
  globals: { spaceViewpoint: 'guestHostOffline' },
  render: (args, context) => home(args, context, { people: [] }),
};

/** Something just happened in the space: the activity button tells it in a few words. */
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

/**
 * The viewer has an unfinished game elsewhere: the way back to it sits at
 * the top of the space's home, above the games.
 */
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
    const invite = () => canvas.findByTestId(SPACE_HOME_INVITE_TEST_ID);
    await expect(await invite()).toBeVisible();
    const top = async () =>
      (await canvas.findByText('Play now')).getBoundingClientRect().top;
    const before = await top();
    advanceStoryTime(canvasElement, 600);
    await expect(await canvas.findByText(JORDAN.name)).toBeVisible();
    const roster = canvas.getByRole('region', { name: 'In this space' });
    const members = within(roster).getByRole('button');
    await expect(members.getBoundingClientRect().width).toBe(
      roster.getBoundingClientRect().width
    );
    await expect(await top()).toBe(before);
    advanceStoryTime(canvasElement, 600);
    await expect(await invite()).toBeVisible();
    await expect(await top()).toBe(before);
  },
};
