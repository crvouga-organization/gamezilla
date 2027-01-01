import { useClock, useTimers } from '@platform/clock-client/solid';
import { createTimerAnimationFramePort } from '@platform/clock-shared/frame-scheduler';
import type { JSX } from '@solidjs/web';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import {
  ColdSpacesShell,
  type ColdSpacesShellProps,
} from './cold-spaces-shell';

function ColdStart(
  props: Pick<ColdSpacesShellProps, 'onUsable' | 'onIntent'>
): JSX.Element {
  const clock = useClock();
  const timers = useTimers();
  return (
    <ColdSpacesShell
      clock={clock}
      timers={timers}
      frame={createTimerAnimationFramePort(clock, timers)}
      onUsable={props.onUsable}
      onIntent={props.onIntent}
    />
  );
}

const meta = {
  id: 'screens-shell-cold-spaces',
  title: 'Screens/Shell/Cold spaces',
  component: ColdSpacesShell,
  parameters: { liveAudio: true },
  args: { onUsable: fn(), onIntent: fn() },
  render: (args) => (
    <ColdStart onUsable={args.onUsable} onIntent={args.onIntent} />
  ),
} satisfies Meta<typeof ColdSpacesShell>;
export default meta;
type Story = StoryObj<typeof ColdSpacesShell>;

/** The first paint on `/`: usable at once, while the rest still loads. */
export const Opening: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const shown = await canvas.findByText('No spaces yet');
    await expect(shown).toBeVisible();
    await expect(
      canvas.getByText(
        'Choose New space to pick a game. Play solo or invite friends with a link.'
      )
    ).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'New space' }));
    await expect(args.onIntent).toHaveBeenCalledWith({ kind: 'start-space' });
    await userEvent.click(canvas.getByRole('button', { name: 'Play now' }));
    await expect(args.onIntent).toHaveBeenLastCalledWith({
      kind: 'play',
      href: '/play',
    });
  },
};

/** A tap during startup selects Games immediately and waits for the live list. */
export const LoadingGames: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const games = await canvas.findByRole('tab', { name: 'Games' });
    await userEvent.click(games);
    await expect(games).toHaveAttribute('aria-selected', 'true');
    await expect(args.onIntent).toHaveBeenCalledWith({ kind: 'games' });
    await expect(canvas.getByRole('status')).toHaveTextContent(
      'Loading games…'
    );
    await expect(canvas.queryByRole('button', { name: 'Play now' })).toBeNull();
    await expect(
      canvas.getByRole('button', { name: 'New space' })
    ).toBeVisible();
  },
};
