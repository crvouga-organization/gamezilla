import { dinosaurPreset } from '@platform/dinosaur-pet-client/catalog';
import { FIRST_PET } from '@product/permissions-shared/dinosaur';
import { createMemo, createSignal } from 'solid-js';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { AvatarEditorScreenView } from './avatar-editor-screen-view';
import { dinosaurHistory } from './use-avatar-editor';

const meta = {
  id: 'screens-profile-avatar',
  title: 'Screens/Profile/Dinosaur studio',
  component: AvatarEditorScreenView,
  parameters: { appRouter: true },
  args: {
    status: 'ready',
    draft: FIRST_PET,
    editable: true,
    fromProfile: true,
    canSave: false,
    canReset: false,
    canUndo: false,
    canRedo: false,
    confirmingDiscard: false,
    onDraftChange: fn(),
    onUndo: fn(),
    onRedo: fn(),
    onReset: fn(),
    onBack: fn(),
    onConfirmDiscard: fn(),
    onKeepEditing: fn(),
    onSave: fn(async () => {}),
  },
  render: (args) => {
    const [saved, setSaved] = createSignal<typeof args.draft>();
    const history = dinosaurHistory(createMemo(() => saved() ?? args.draft));
    async function save() {
      const submitted = history.draft();
      await args.onSave();
      setSaved(submitted);
      history.committed();
    }
    return (
      <AvatarEditorScreenView
        status={args.status}
        fromProfile={args.fromProfile}
        editable={args.editable}
        confirmingDiscard={args.confirmingDiscard}
        onBack={args.onBack}
        onConfirmDiscard={args.onConfirmDiscard}
        onKeepEditing={args.onKeepEditing}
        onSave={save}
        draft={history.draft()}
        canSave={history.changed()}
        canReset={history.changed()}
        canUndo={history.canUndo()}
        canRedo={history.canRedo()}
        onDraftChange={history.update}
        onUndo={history.undo}
        onRedo={history.redo}
        onReset={history.reset}
      />
    );
  },
} satisfies Meta<typeof AvatarEditorScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Ready: Story = {};
export const Preview: Story = { args: { editable: false } };
export const Soft: Story = {
  args: {
    draft: { ...FIRST_PET, look: dinosaurPreset('soft') },
  },
};
export const Bold: Story = {
  args: {
    draft: { ...FIRST_PET, look: dinosaurPreset('bold') },
  },
};
export const ChangeLook: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    await userEvent.click(await page.findByTestId('pet-style-bold'));
    await expect(page.getByTestId('pet-preview')).toHaveAttribute(
      'data-style',
      'bold'
    );
    await userEvent.click(page.getByTestId('pet-tools'));
    await userEvent.click(page.getByTestId('pet-undo'));
    await expect(page.getByTestId('pet-preview')).toHaveAttribute(
      'data-style',
      'classic'
    );
    await userEvent.click(page.getByTestId('pet-redo'));
    await userEvent.click(page.getByTestId('pet-tools'));
    await expect(page.getByTestId('pet-preview')).toHaveAttribute(
      'data-style',
      'bold'
    );
    await expect(page.getByTestId('pet-style-bold')).toBeChecked();
  },
};

export const SaveFailed: Story = {
  render: (args) =>
    meta.render({
      ...args,
      onSave: fn(args.onSave).mockRejectedValueOnce(new Error('offline')),
    }),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    await userEvent.click(await page.findByTestId('pet-style-bold'));
    const save = page.getByRole('button', { name: 'Save privately' });
    await userEvent.click(save);
    await expect(await page.findByRole('alert')).toHaveTextContent(
      'Couldn’t save your dinosaur'
    );
    await expect(page.getByTestId('pet-style-bold')).toBeChecked();
    await expect(save).toBeEnabled();
  },
};
