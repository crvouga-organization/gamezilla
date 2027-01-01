import { boardArgs } from '@product/game-session-client/game-frame-table.example';
import { heartsRules } from '@product/hearts-shared/hearts-rules';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { HeartsBoard } from './hearts-board';
import { renderPassJourney } from './hearts-pass-journey.example';
import { renderPassRecovery } from './hearts-recovery.example';
import { withPreferences } from './hearts-saved-preferences';

const meta = {
  id: 'screens-games-hearts-interaction',
  title: 'Screens/Space/Boards/Hearts/Passing into play',
  component: HeartsBoard,
  args: boardArgs(heartsRules.initial()),
  parameters: { appRouter: true, controls: { disable: true } },
  render: (_args, context) => renderPassJourney(context),
} satisfies Meta<typeof HeartsBoard>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A deterministic exchange and trick for trusted touch, mouse and keyboard input.
 * The fixture rotates the viewer through the four players, using the real
 * legal-card rules. It does not emulate server transport or persistence.
 */
export const PassAndPlay: Story = {};

export const ConfirmEachPlay: Story = {
  render: (_args, context) =>
    withPreferences({ confirmPlay: true }, () => renderPassJourney(context)),
};

/** A refused pass keeps the three choices; retry clears the real frame notice.
 * This is a deterministic response fixture, not live transport evidence.
 */
export const RetryPass: Story = {
  render: (_args, context) => renderPassRecovery(context),
};
