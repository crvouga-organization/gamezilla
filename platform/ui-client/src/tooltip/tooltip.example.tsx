import { IconButton } from '@platform/ui-client/icon-button';
import {
  BellIcon,
  SettingsIcon,
  UserIcon,
} from '@platform/ui-client/icons';
import type { TooltipPlacement } from '@platform/ui-client/tooltip';
import { Tooltip } from '@platform/ui-client/tooltip';
import type { JSX } from '@solidjs/web';
import { For } from 'solid-js';
import { ExampleRoot } from '../../storybook/fixtures/example-root';

const PLACEMENTS: readonly TooltipPlacement[] = [
  'bottom',
  'top',
  'bottom-start',
  'bottom-end',
];

export default function TooltipExample(): JSX.Element {
  return (
    <ExampleRoot>
      <p class="text textCaption">
        {
          'Hover an icon button, or reach it with Tab, to see its label. Escape hides it.'
        }
      </p>

      <div class="box flex-row flex-wrap gap-6 items-center py-8">
        <For each={PLACEMENTS}>
          {(placement) => (
            <IconButton
              label={`Settings (${placement})`}
              tooltip="default"
              tooltipPlacement={placement}
              onClick={() => undefined}
            >
              <SettingsIcon size="lg" />
            </IconButton>
          )}
        </For>
        <IconButton
          label="Account"
          tooltip="default"
          tooltipFloating
          onClick={() => undefined}
        >
          <UserIcon size="lg" />
        </IconButton>
        <Tooltip label="A longer label wraps onto a second line before it clamps.">
          <IconButton label="Alerts" tooltip="none" onClick={() => undefined}>
            <BellIcon size="lg" />
          </IconButton>
        </Tooltip>
      </div>
    </ExampleRoot>
  );
}
