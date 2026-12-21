import type { RecommendedSpacesResult } from '@libs/spaces-shared-ts/recommended-spaces-query';
import { markWritten } from '@libs/moderation-shared-ts/user-written';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import {
  type ExampleSpace,
  GAME_NIGHT,
  JORDAN,
  MORGAN,
  MY_SPACE,
  ROBINS_SPACE,
  seedFriends,
  seedPeople,
  seedSpace,
} from '@libs/app-root-client-ts/app-people.example';
import { spacesApp } from './space-app-story.example';
import { SpacesScreen } from './spaces-screen';

const LOADED = { timeout: 15_000 };

function recommended(
  space: ExampleSpace,
  reason: 'hosted_by_friend' | 'active_now'
): RecommendedSpacesResult['spaces'][number] {
  return {
    spaceId: space.id,
    title:
      space.title === null ? null : markWritten('spaceTitle', space.title),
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

const RECOMMENDED: RecommendedSpacesResult = {
  spaces: [
    recommended(GAME_NIGHT, 'hosted_by_friend'),
    recommended(ROBINS_SPACE, 'active_now'),
  ],
};

const meta = {
  id: 'screens-app-spaces',
  title: 'Screens/App/Spaces',
  component: SpacesScreen,
  parameters: { liveAudio: true },
  render: spacesApp(),
} satisfies Meta<typeof SpacesScreen>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A first visit has no spaces yet and offers to sign in to keep progress. */
export const FirstVisit: Story = {
  render: spacesApp({ signedIn: false, data: [] }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByText('Sign in to save your progress', undefined, LOADED)
    ).toBeVisible();
  },
};

/** Discover lists spaces to join, with friends' spaces to filter by. */
export const Discover: Story = {
  render: spacesApp({
    data: [seedPeople, seedFriends(JORDAN, MORGAN)],
    answers: { recommendedSpaces: RECOMMENDED },
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByText('Discover', undefined, LOADED)
    );
    await expect(
      await canvas.findByText('Friday game night', undefined, LOADED)
    ).toBeVisible();
  },
};

/** Reporting a space asks first, because it also blocks the host. */
export const ReportSpace: Story = {
  render: Discover.render,
  play: async (context) => {
    await Discover.play?.(context);
    const page = within(document.body);
    await userEvent.click(
      await page.findByTestId(
        `report-space-${GAME_NIGHT.id}`,
        undefined,
        LOADED
      )
    );
    await expect(
      await page.findByText('Report this content and block its creator?')
    ).toBeVisible();
  },
};

/** Stopped lists the spaces the person can start again. */
export const Stopped: Story = {
  render: spacesApp({ data: [seedPeople, seedSpace({ ...MY_SPACE, stopped: true })] }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByText('Stopped', undefined, LOADED));
    await expect(
      await canvas.findByText('Chess with friends', undefined, LOADED)
    ).toBeVisible();
  },
};

/** Hosting one space already, New space explains the limit and the plans. */
export const HostingLimitReached: Story = {
  render: spacesApp({ data: [seedPeople, seedSpace(MY_SPACE)] }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByText('Chess with friends', undefined, LOADED);
    await userEvent.click(canvas.getByTestId(Handles.spaceStart));
    await expect(
      await within(document.body).findByTestId(
        Handles.spacesHostingLimit,
        undefined,
        LOADED
      )
    ).toBeVisible();
  },
};
