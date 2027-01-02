import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import {
  expectSpaceBarActions,
  type SpaceMatrix,
} from '../../storybook/fixtures/space-story-globals';
import {
  SPACE_STORY_VIEWPOINTS,
  type SpaceStoryViewpoint,
  spaceStoryViewpointOf,
} from '../../storybook/fixtures/space-story-viewpoint';
import { SpaceLauncher } from './index';
import SpaceLauncherExample, {
  type SpaceLauncherExampleProps,
} from './space-launcher.example';

type Args = Omit<SpaceLauncherExampleProps, 'viewpoint'>;

const meta = {
  id: 'space-choosing',
  title: 'Templates/Space/SpaceLauncher',
  component: SpaceLauncher,
  tags: ['autodocs', 'viewport-responsive'],
  args: {
    onBack: fn(),
    onMembers: fn(),
    onSettings: fn(),
    onMinimize: fn(),
    onLeave: fn(),
    onStop: fn(),
    onPersonAction: fn(),
    onChoose: fn(),
  },
  parameters: { layout: 'fullscreen', controls: { disable: true } },
  render: (args, { globals }) => (
    <SpaceLauncherExample
      {...args}
      viewpoint={spaceStoryViewpointOf(globals)}
    />
  ),
} satisfies Meta<Args>;
export default meta;

type Story = StoryObj<Args>;

async function expectHostPicks(
  args: Args,
  canvasElement: HTMLElement
): Promise<void> {
  const canvas = within(canvasElement);
  const play = within(canvas.getByRole('region', { name: 'Play' }));
  await expect(
    canvas.getByRole('heading', { name: 'Choose a mode' })
  ).toBeVisible();
  await userEvent.click(play.getByRole('button', { name: /Find a match/ }));
  await expect(args.onChoose).toHaveBeenCalledWith('multiplayer');
}

async function expectGuestWatches(canvasElement: HTMLElement): Promise<void> {
  const canvas = within(canvasElement);
  await expect(
    canvas.getByRole('heading', { name: 'bob is choosing a mode' })
  ).toBeVisible();
  await expect(
    canvas.getByRole('button', { name: /Find a match/ })
  ).toHaveAttribute('aria-disabled', 'true');
}

async function expectFollowing(
  args: Args,
  canvasElement: HTMLElement,
  viewpoint: SpaceStoryViewpoint
): Promise<void> {
  const canvas = within(canvasElement);
  const heading = viewpoint.paused
    ? 'Waiting to reconnect'
    : viewpoint.can.chooseGame
      ? 'Watching mode selection'
      : 'bob is choosing a mode';
  await expect(canvas.getByRole('heading', { name: heading })).toBeVisible();
  await expect(
    canvas.getByRole('button', { name: /Find a match/ })
  ).toBeDisabled();
  await expect(args.onChoose).not.toHaveBeenCalled();
}

/**
 * bob's space while bob chooses a mode, seen from the toolbar's viewpoint.
 * The host chooses: every mode is selectable and opens that mode directly,
 * where the game itself is chosen as a parameter. A guest watches while
 * the host picks a mode.
 */
export const Screen: Story = {
  parameters: {
    spaceMatrix: {
      games: ['light-cycles'],
      viewpoints: SPACE_STORY_VIEWPOINTS,
    } satisfies SpaceMatrix,
  },
  play: async ({ args, canvasElement, globals }) => {
    const viewpoint = spaceStoryViewpointOf(globals);
    if (viewpoint.readOnly)
      await expectFollowing(args, canvasElement, viewpoint);
    else if (viewpoint.can.chooseGame)
      await expectHostPicks(args, canvasElement);
    else await expectGuestWatches(canvasElement);
    await expectSpaceBarActions(canvasElement, viewpoint);
  },
};
