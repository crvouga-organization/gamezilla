import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { EyeIcon } from '@pkgs/ui-root-client-ts/icons';
import { Tooltip } from '@pkgs/ui-root-client-ts/tooltip';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { GameWatcherCount } from '../game-watching/index';

export type SpectatorCount = { value: number; label: string };

/**
 * Compact, game-agnostic marker for a read-only spectator surface: a sunken
 * (`surfaceMuted`) pill with an eye and "Spectating". Keep this in the
 * design system so every game uses the same affordance and footprint. With
 * `count`, the number watching follows it as a sibling `GameWatcherCount`.
 */
export function SpectatorIndicator(props: {
  count?: SpectatorCount | undefined;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <>
      <Tooltip
        label={<Trans>Spectating — controls are disabled</Trans>}
        placement="bottom"
        floating
        dataSet={{ component: 'SpectatorIndicator' }}
      >
        <div
          class="box flex-row items-center gap-1 rounded-full px-2 h-6 bg-surface-muted"
          aria-label={t`Spectating; controls are disabled`}
          data-spectating=""
          data-testid="spectator-indicator"
        >
          <EyeIcon size="sm" tone="secondary" />
          <span class="text textLabel text-text-secondary whitespace-nowrap">
            <Trans>Spectating</Trans>
          </span>
        </div>
      </Tooltip>
      <Show when={props.count}>
        {(count) => (
          <GameWatcherCount value={count().value} label={count().label} />
        )}
      </Show>
    </>
  );
}

import { Viewers, WatchingMatch } from '../game-watching/index';

type AudienceSubject =
  | { subject: 'match' | 'lesson' | 'puzzle' }
  | { subject: 'viewers'; count: number };
/** Describe who is watching or following the current game. */
export function Audience(props: AudienceSubject) {
  const count = () => (props.subject === 'viewers' ? props.count : 0);
  return (
    <Show
      when={props.subject !== 'viewers'}
      fallback={<Viewers count={count()} />}
    >
      <Show when={props.subject === 'match'} fallback={<SpectatorIndicator />}>
        <WatchingMatch />
      </Show>
    </Show>
  );
}
