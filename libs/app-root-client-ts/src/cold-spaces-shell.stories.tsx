import {
  type FramePort,
  useClock,
  useTimers,
} from '@pkgs/clock-client-ts/solid';
import type { JSX } from '@solidjs/web';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { ColdSpacesShell, type ColdSpacesShellProps } from './cold-spaces-shell';
import { createTimerAnimationFramePort } from './in-memory-client-ports';

function ColdStart(
  props: Pick<ColdSpacesShellProps, 'onUsable' | 'onIntent'>
): JSX.Element {
  const clock = useClock();
  const timers = useTimers();
  const frame: FramePort = createTimerAnimationFramePort(clock, timers);
  return (
    <ColdSpacesShell
      clock={clock}
      timers={timers}
      frame={frame}
      onUsable={props.onUsable}
      onIntent={props.onIntent}
    />
  );
}

const meta = {
  id: 'screens-shell-cold-spaces',
  title: 'Screens/Shell/Cold spaces',
  component: ColdStart,
  parameters: { liveAudio: true },
  args: { onUsable: fn(), onIntent: fn() },
} satisfies Meta<typeof ColdStart>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The first paint on `/`: usable at once, while the rest still loads. */
export const Opening: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('No spaces yet')).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'New space' }));
    await expect(args.onIntent).toHaveBeenCalledWith({ kind: 'start-space' });
  },
};
