import { markWritten } from '@product/moderation-shared/user-written';
import type { RecommendedSpace } from '@product/spaces-shared/recommended-spaces-query';
import { Handles } from '@product/test-ids-shared/handles';
import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { seedFriends } from './example-friendships.example';
import { JORDAN, MORGAN, seedPeople } from './example-people.example';
import {
  type ExampleSpace,
  GAME_NIGHT,
  MY_SPACE,
  ROBINS_SPACE,
  seedSpace,
} from './example-spaces.example';
import { spacesApp } from './space-app-story.example';
import { SpacesScreen } from './spaces-screen';

const LOADED = { timeout: 15_000 };

function recommended(
  space: ExampleSpace,
  reason: 'hosted_by_friend' | 'active_now'
): RecommendedSpace {
  return {
    spaceId: space.id,
    title: space.title === null ? null : markWritten('spaceTitle', space.title),
    hostId: space.host.id,
    hostUsername: markWritten('username', space.host.username),
    hostAvatarConfig: null,
    participantCount: space.guests.length + 1,
    friendsInsideCount: reason === 'hosted_by_friend' ? 1 : 0,
    hostLocationLabel: null,
    reason,
    score: 1,
  };
}

const RECOMMENDED: { readonly spaces: RecommendedSpace[] } = {
  spaces: [
    recommended(GAME_NIGHT, 'hosted_by_friend'),
    recommended(ROBINS_SPACE, 'active_now'),
  ],
};

const discoverSpaces = spacesApp({
  synced: [seedPeople, seedFriends(JORDAN, MORGAN)],
  answers: { recommendedSpaces: RECOMMENDED },
});

const meta = {
  id: 'screens-app-spaces',
  title: 'Screens/App/Spaces',
  component: SpacesScreen,
  parameters: { liveAudio: true, appViewport: true },
  render: () => spacesApp()(),
} satisfies Meta<typeof SpacesScreen>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A first visit has no spaces yet and offers to sign in to keep progress. */
export const FirstVisit: Story = {
  render: () => spacesApp({ visitor: 'guest', synced: [] })(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const shown = await canvas.findByText(
      'Sign in to save your progress',
      undefined,
      LOADED
    );
    await expect(shown).toBeVisible();
  },
};

/** Discover lists spaces to join, with friends' spaces to filter by. */
export const Discover: Story = {
  render: () => discoverSpaces(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const target = await canvas.findByText('Discover', undefined, LOADED);
    await userEvent.click(target);
    const shown = await canvas.findByRole(
      'link',
      {
        name: 'F Friday game night 2 joined, including 1 friend · Hosted by your friend jordan_plays View host profile',
      },
      LOADED
    );
    await expect(shown).toBeVisible();
    await expect(shown).toHaveAttribute(
      'href',
      `/profile/user/${GAME_NIGHT.host.id}`
    );
    const robin = canvas.getByRole('link', {
      name: 'R robin_42’s space 1 joined View host profile',
    });
    await expect(robin).toBeVisible();
    await expect(robin).toHaveAttribute(
      'href',
      `/profile/user/${ROBINS_SPACE.host.id}`
    );
    const host = canvas.getByText(/Hosted by your friend jordan_plays/);
    await expect(host.scrollHeight).toBeLessThanOrEqual(host.clientHeight + 1);
    await expect(
      canvas.getByTestId(Handles.spaceStart).getBoundingClientRect().bottom
    ).toBeLessThanOrEqual(
      canvasElement.ownerDocument.documentElement.clientHeight
    );
    await expect(
      canvas.getByRole('button', { name: 'Join robin_42’s space' })
    ).toBeVisible();
    await expect(
      canvas.getByRole('button', { name: 'Report Friday game night' })
    ).toHaveAttribute('aria-haspopup', 'dialog');
  },
};

/** Reporting a space asks first, because it also blocks the host. */
export const ReportSpace: Story = {
  render: () => discoverSpaces(),
  play: async (context) => {
    await Discover.play?.(context);
    const page = within(document.body);
    const target = await page.findByTestId(
      `report-space-${GAME_NIGHT.id}`,
      undefined,
      LOADED
    );
    await userEvent.click(target);
    const shown = await page.findByText(
      'Report this content and block its creator?'
    );
    await expect(shown).toBeVisible();
  },
};

/** Stopped lists the spaces the person can start again. */
export const Stopped: Story = {
  render: () =>
    spacesApp({
      synced: [seedPeople, seedSpace({ ...MY_SPACE, stopped: true })],
    })(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const target = await canvas.findByText('Stopped', undefined, LOADED);
    await userEvent.click(target);
    const shown = await canvas.findByText(
      'Chess with friends',
      undefined,
      LOADED
    );
    await expect(shown).toBeVisible();
  },
};

/** Hosting one space already, New space explains the limit and the plans. */
export const HostingLimitReached: Story = {
  render: () => spacesApp({ synced: [seedPeople, seedSpace(MY_SPACE)] })(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByText('Chess with friends', undefined, LOADED);
    await userEvent.click(canvas.getByTestId(Handles.spaceStart));
    const page = within(document.body);
    const shown = await page.findByTestId(
      Handles.spacesHostingLimit,
      undefined,
      LOADED
    );
    await expect(shown).toBeVisible();
  },
};
