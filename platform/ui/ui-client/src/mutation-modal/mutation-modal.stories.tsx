import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import {
  advanceStoryTime,
  expectWaitShown,
  outlastLoadingDelay,
} from '../../storybook/fixtures/story-time';
import { MutationModal } from './index';
import Example, { MutationModalStateExample } from './mutation-modal.example';

const meta = {
  id: 'components-overlay-mutationmodal',
  title: 'Organisms/MutationModal',
  component: MutationModal,
  tags: ['autodocs'],
} satisfies Meta;
export default meta;

export const States: StoryObj = {
  tags: ['!manifest'],
  parameters: { controls: { disable: true } },
  render: () => <Example />,
};
type MutationArgs = {
  outcome: 'success' | 'retry';
  onOperation: (attempt: number) => void;
  onClose: () => void;
};

/** Ask for confirmation before stopping a space; each phase fades in as its own dialog. */
export const Confirm: StoryObj<MutationArgs> = {
  args: { outcome: 'success', onOperation: fn(), onClose: fn() },
  argTypes: {
    outcome: { control: 'inline-radio', options: ['success', 'retry'] },
    onOperation: { control: false },
    onClose: { control: false },
  },
  parameters: { controls: { include: ['outcome'] } },
  render: (args) => <MutationModalStateExample {...args} />,
};

async function stopSpace(
  canvasElement: HTMLElement,
  args: MutationArgs,
  attempt: number
): Promise<HTMLElement> {
  const canvas = within(canvasElement);
  await userEvent.click(canvas.getByRole('button', { name: 'Stop space' }));
  outlastLoadingDelay(canvasElement);
  const caption = await canvas.findByText('Stopping space…');
  await expect(args.onOperation).toHaveBeenCalledTimes(attempt);
  await expect(args.onOperation).toHaveBeenLastCalledWith(attempt);
  return caption;
}

/** Keep the dialog open with progress while the confirmed operation is pending. */
export const Loading: StoryObj<MutationArgs> = {
  ...Confirm,
  play: async ({ canvasElement, args }) => {
    const caption = await stopSpace(canvasElement, args, 1);
    await expectWaitShown(caption);
  },
};

function advanceOperation(canvasElement: HTMLElement): void {
  advanceStoryTime(canvasElement, 900);
}

async function expectSpaceEnded(canvasElement: HTMLElement): Promise<void> {
  const canvas = within(canvasElement);
  await waitFor(() =>
    expect(canvas.getByRole('dialog', { name: 'Space stopped' })).toBeVisible()
  );
  await expect(canvas.getByRole('status')).toHaveTextContent(
    'Everyone has been returned to the lobby.'
  );
}

/** Confirm the completed operation and let the person dismiss the result. */
export const Success: StoryObj<MutationArgs> = {
  ...Confirm,
  play: async (context) => {
    await stopSpace(context.canvasElement, context.args, 1);
    advanceOperation(context.canvasElement);
    await expectSpaceEnded(context.canvasElement);
    await expect(
      within(context.canvasElement).getByRole('button', {
        name: 'Done',
      })
    ).toBeVisible();
  },
};

/** A refused operation retains the dialog and offers a safe retry. */
export const Error: StoryObj<MutationArgs> = {
  ...Confirm,
  args: { ...Confirm.args, outcome: 'retry' },
  play: async (context) => {
    await stopSpace(context.canvasElement, context.args, 1);
    advanceOperation(context.canvasElement);
    await expect(
      await within(context.canvasElement).findByRole('alert')
    ).toHaveTextContent(
      "This didn't go through. Check your connection and try again."
    );
    const canvas = within(
      await within(context.canvasElement).findByRole('dialog', {
        name: 'Stop space?',
      })
    );
    await expect(
      canvas.getByText('Everyone will leave this space. This cannot be undone.')
    ).toBeVisible();
    await expect(
      canvas.getByRole('button', { name: 'Stop space' })
    ).toHaveAttribute('data-intent', 'danger');
    await expect(canvas.getByRole('button', { name: 'Cancel' })).toBeEnabled();
  },
};

/** Confirm the destructive action again after a refusal. */
export const Recovery: StoryObj<MutationArgs> = {
  ...Error,
  play: async (context) => {
    await Error.play?.(context);
    const canvas = within(context.canvasElement);
    await context.step('Retry the refused operation', async () => {
      await stopSpace(context.canvasElement, context.args, 2);
      advanceOperation(context.canvasElement);
      await expectSpaceEnded(context.canvasElement);
      await waitFor(() =>
        expect(canvas.queryByRole('alert')).not.toBeInTheDocument()
      );
    });
  },
};
