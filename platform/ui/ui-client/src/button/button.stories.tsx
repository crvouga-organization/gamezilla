import { createSignal } from 'solid-js';
import { useArgs } from 'storybook/preview-api';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { Badge } from '../badge';
import { Chip } from '../chip';
import { FloatingActionButton } from '../floating-action-button';
import { SegmentedControl } from '../segmented-control';
import { SocialSignInButton } from '../social-sign-in-button';
import { StackHorizontal } from '../stack';
import Example from './button.example';
import { Button } from './index';

const meta = {
  id: 'components-inputs-button',
  title: 'Atoms/Button',
  component: Button,
  tags: ['autodocs'],
  parameters: { test: { restoreMocks: false } },
  args: { onClick: fn() },
  argTypes: {
    title: { control: 'text' },
    intent: { control: 'select', options: ['primary', 'neutral', 'danger'] },
    variant: { control: 'select', options: ['solid', 'outline', 'ghost'] },
    size: { control: 'select', options: ['sm', 'md', 'lg'] },
    disabled: { control: 'boolean' },
    loading: { control: 'boolean' },
    loadingLabel: { control: 'text' },
    onClick: { control: false },
  },
  render: (args) => <Button {...args} />,
} satisfies Meta<typeof Button>;
export default meta;

export const States: StoryObj = {
  tags: ['!manifest'],
  parameters: { controls: { disable: true } },
  render: () => <Example />,
};

/**
 * Use one primary button for the main action in a view; choose neutral intent
 * for alternatives. Controls explore the same production prop contract. The
 * button keeps its own width here, so its label stays put while it is edited.
 * @summary The main action in a view
 */
export const Interactive: StoryObj<typeof meta> = {
  parameters: { layout: 'padded' },
  args: { title: 'Save', intent: 'primary', size: 'md', variant: 'solid' },
  render: (args) => (
    <StackHorizontal>
      <StackHorizontal>
        <Button {...args} />
      </StackHorizontal>
    </StackHorizontal>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const button = canvas.getByRole('button', { name: 'Save' });
    button.focus();
    await expect(button).toHaveFocus();
  },
};
/** Keep the action visible but unavailable until its prerequisites are met. */
export const Disabled: StoryObj<typeof meta> = {
  parameters: { layout: 'padded' },
  args: { title: 'Save', disabled: true },
};
/** Prevent duplicate submissions and show progress while saving. */
export const Loading: StoryObj<typeof meta> = {
  parameters: { layout: 'padded' },
  args: { title: 'Save', loading: true, loadingLabel: 'Saving…' },
};
/** Uses the same args update channel as Controls and keeps a single Solid mount. */
export const ArgUpdates: StoryObj<typeof meta> = {
  parameters: { layout: 'padded' },
  tags: ['!manifest'],
  args: { title: 'Change label' },
  render: (args) => {
    const [, updateArgs] = useArgs();
    return (
      <Button
        {...args}
        onClick={() => {
          args.onClick?.();
          updateArgs({ title: 'Updated label' });
        }}
      />
    );
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Change label' }));
    await waitFor(() =>
      expect(
        canvas.getByRole('button', { name: 'Updated label' })
      ).toBeInTheDocument()
    );
    await expect(canvas.getAllByRole('button')).toHaveLength(1);
  },
};

/** Long labels share a narrow column while an operation starts and finishes. */
export const NarrowActions: StoryObj = {
  parameters: { layout: 'padded' },
  render: () => {
    const [pending, setPending] = createSignal(false);
    const [selection, select] = createSignal('team');
    const loadingLabel = 'Saving changes to your preferences';
    return (
      <div class="box gap-3 max-w-full w-56">
        <Button title="Save" loadingLabel={loadingLabel} loading={pending()} />
        <Button
          title="Send"
          loadingLabel={<span>Sending your invitation to the team</span>}
          loading={pending()}
        />
        <FloatingActionButton
          aria-label="Publish"
          label="Publish"
          loadingLabel="Publishing your changes"
          loading={pending()}
        />
        <SocialSignInButton
          provider="google"
          label="Continue with your Google account"
          loadingLabel="Connecting…"
          loading={pending()}
          onClick={() => setPending(true)}
        />
        <SegmentedControl
          aria-label="Audience"
          selected={selection()}
          onSelect={select}
          segments={[
            { key: 'team', label: 'Team members' },
            { key: 'all', label: 'All participants' },
          ]}
        />
        <Chip label="Include completed tasks" />
        <Badge label="UninterruptedIdentifierWithNoSpaces" />
        <Button
          title="Toggle loading"
          onClick={() => setPending((value) => !value)}
        />
      </div>
    );
  },
};

/**
 * Two compact decisions beside a name in a phone row. Pressing one starts
 * its work: the spinner lies over the button's own face, so neither button
 * grows and the row never reflows. A busy label wider than the button is
 * still its accessible name.
 */
export const CompactDecisionsBusy: StoryObj = {
  parameters: { layout: 'padded' },
  render: () => {
    const [accepting, setAccepting] = createSignal(false);
    return (
      <div class="box flex-row items-center gap-2 w-80 max-w-full">
        <span class="text textBody flex-1 min-w-0 truncate">maria_k</span>
        <Button
          title="Accept"
          size="sm"
          loadingLabel="Accepting…"
          loading={accepting()}
          onClick={() => setAccepting(true)}
        />
        <Button
          title="Decline"
          size="sm"
          intent="neutral"
          variant="outline"
          loadingLabel="Declining…"
        />
      </div>
    );
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const accept = canvas.getByRole('button', { name: 'Accept' });
    const width = accept.getBoundingClientRect().width;
    await userEvent.click(accept);
    await waitFor(() =>
      expect(canvas.getByRole('button', { name: 'Accepting…' })).toBe(accept)
    );
    await expect(accept.getBoundingClientRect().width).toBe(width);
  },
};
