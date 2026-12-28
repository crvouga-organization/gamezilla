import { Alerts } from '@platform/ui-semantic-client/semantic-state';
import { outlastLoadingDelay } from '@platform/ui-semantic-client/testing/examples';
import { RefusedChangeCard } from '@product/app-env-client/refused-change-card';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { AvatarEditorScreenView } from './avatar-editor-screen-view';
import { STORY_PROFILE_ID } from './profile-story.example';

const SAVED = { style: 'funEmoji', seed: STORY_PROFILE_ID, options: {} };

const meta = {
  id: 'screens-profile-avatar',
  title: 'Screens/Profile/Avatar editor',
  component: AvatarEditorScreenView,
  tags: ['autodocs'],
  parameters: {
    appRouter: true,
    controls: { exclude: ['draft', 'notice'] },
  },
  args: {
    status: 'ready',
    draft: SAVED,
    seedFallback: STORY_PROFILE_ID,
    canSave: false,
    confirmingDiscard: false,
    onDraftChange: fn(),
    onRandomizeSeed: fn(),
    onCopySeed: fn(),
    onBack: fn(),
    onConfirmDiscard: fn(),
    onKeepEditing: fn(),
    onSave: fn(() => Promise.resolve()),
  },
} satisfies Meta<typeof AvatarEditorScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The saved avatar, unchanged: Save waits for an edit. */
export const Pristine: Story = {};

/** Change avatar on Profile opens the editor directly. */
export const ProfileShortcut: Story = { args: { fromProfile: true } };

/** The saved avatar is still reading: a placeholder holds the preview's place. */
export const Loading: Story = { args: { status: 'loading' } };

/** A new seed and style: the preview follows the draft and Save is ready. */
export const Edited: Story = {
  args: {
    draft: { style: 'bottts', seed: 'lucky-otter-42', options: {} },
    canSave: true,
  },
};

/** A style with many trait pickers (Lorelei) arranges them in a grid beside a sticky preview. */
export const ManyTraits: Story = {
  args: {
    draft: { style: 'lorelei', seed: STORY_PROFILE_ID, options: {} },
    canSave: true,
  },
};

/** A style with its own backdrops (Shapes) offers them as swatches under the traits. */
export const BackgroundColors: Story = {
  args: {
    draft: { style: 'shapes', seed: STORY_PROFILE_ID, options: {} },
    canSave: true,
  },
};

/** Shuffle, under the preview, requests a new look without saving the draft. */
export const Randomize: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Shuffle for a new look' })
    );
    await expect(args.onRandomizeSeed).toHaveBeenCalledOnce();
    await expect(args.onSave).not.toHaveBeenCalled();
  },
};

/** A blank seed falls back to the person's default look meanwhile. */
export const BlankSeed: Story = {
  args: { draft: { ...SAVED, seed: '' }, canSave: true },
};

/** Leaving with unsaved changes asks first: Discard changes or Keep editing. */
export const ConfirmDiscard: Story = {
  args: {
    draft: { ...SAVED, seed: 'lucky-otter-42' },
    canSave: true,
    confirmingDiscard: true,
  },
};

/** A refused avatar change appears in the page alerts. */
export const RefusedChange: Story = {
  render: (args) => (
    <AvatarEditorScreenView
      fromProfile={args.fromProfile}
      status={args.status}
      draft={args.draft}
      seedFallback={args.seedFallback}
      canSave={args.canSave}
      confirmingDiscard={args.confirmingDiscard}
      onDraftChange={args.onDraftChange}
      onRandomizeSeed={args.onRandomizeSeed}
      onCopySeed={args.onCopySeed}
      onBack={args.onBack}
      onConfirmDiscard={args.onConfirmDiscard}
      onKeepEditing={args.onKeepEditing}
      onSave={args.onSave}
      notice={
        <Alerts scope="page" lifetime="event">
          <RefusedChangeCard
            refusal={{
              mutationId: '3b9f0c2e-0000-4000-8000-000000000002',
              mutationName: 'patchAvatar',
              code: 'FORBIDDEN',
              message: 'Forbidden',
              meta: null,
            }}
            onDismiss={() => undefined}
          />
        </Alerts>
      }
    />
  ),
};

/** Save is in flight: the button says so. */
export const Saving: Story = {
  args: {
    draft: { ...SAVED, seed: 'lucky-otter-42' },
    canSave: true,
    onSave: fn(() => new Promise<void>(() => undefined)),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Save' }));
    outlastLoadingDelay(canvasElement);
    await expect(
      await canvas.findByRole('button', { name: 'Saving…' })
    ).toBeVisible();
  },
};

/** The save failed: an alert says so and the draft is kept for a retry. */
export const SaveFailed: Story = {
  args: {
    draft: { ...SAVED, seed: 'lucky-otter-42' },
    canSave: true,
    onSave: fn(() => Promise.reject(new Error('offline'))),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Save' }));
    await expect(await canvas.findByRole('alert')).toHaveTextContent(
      "Couldn't save"
    );
    await expect(canvas.getByRole('button', { name: 'Save' })).toBeEnabled();
  },
};
