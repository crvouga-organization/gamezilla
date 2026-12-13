import type { PerfSnapshot } from '@libs/app-root-shared-ts/types';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import {
  Collection,
  Entry,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { Page } from '@pkgs/ui-semantic-client-ts/semantic-page';
import { Setting } from '@pkgs/ui-semantic-client-ts/semantic-status';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

function LiveMetrics(props: { readonly snap: PerfSnapshot }): JSX.Element {
  const { t } = useLingui();
  const inp = (): string => {
    const ms = props.snap.inpMs;
    return ms === null ? '—' : `${String(ms)} ms`;
  };

  return (
    <Collection
      scope="topic"
      title={<Trans>Live metrics</Trans>}
      note={<Trans>Sampled from this tab while the monitor is on.</Trans>}
      dataSet={{ testid: 'perf-live-metrics' }}
    >
      <Entry
        behavior="read"
        title={t`Frames per second`}
        value={String(props.snap.fps)}
      />
      <Entry
        behavior="read"
        title={t`Interaction to next paint`}
        value={inp()}
      />
      <Entry
        behavior="read"
        title={t`Long tasks`}
        value={String(props.snap.longTaskCount)}
      />
      <Show when={props.snap.longestScript}>
        {(script) => (
          <Entry behavior="read" title={t`Slowest script`} value={script()} />
        )}
      </Show>
    </Collection>
  );
}

export type PerformanceSettingsScreenViewProps = {
  /** Whether the performance monitor banner is on. */
  readonly enabled: boolean;
  /** The latest sampled metrics; listed only while the monitor is on. */
  readonly metrics: PerfSnapshot;
  readonly onEnabledChange: (enabled: boolean) => void;
};

/**
 * `/more/performance`, presentational: the performance monitor switch and,
 * while it is on, the live sampled metrics. `PerformanceSettingsScreen` wires
 * the preference and the sampler.
 */
export function PerformanceSettingsScreenView(
  props: PerformanceSettingsScreenViewProps
): JSX.Element {
  const { t } = useLingui();
  return (
    <Page
      purpose="settings"
      route="performance"
      trail={[
        { name: <Trans>Profile</Trans>, href: '/profile' },
        { name: <Trans>Settings</Trans>, href: '/more' },
        {
          name: <Trans>Connection status</Trans>,
          href: '/more/troubleshooting',
        },
        { name: <Trans>Performance</Trans> },
      ]}
    >
      <Collection
        scope="topic"
        title={<Trans>Monitor</Trans>}
        note={
          <Trans>
            Shows a live FPS / INP top banner. Useful for diagnosing jank on
            low-end devices. Off by default.
          </Trans>
        }
      >
        <Entry
          behavior="read"
          title={t`Performance monitor`}
          description={props.enabled ? t`On` : t`Off`}
          topic="monitor"
          control={
            <Setting
              value={props.enabled}
              change={props.onEnabledChange}
              accessibleName={t`Performance monitor`}
              dataSet={{ testid: 'perf-hud-switch' }}
            />
          }
        />
      </Collection>
      <Show when={props.enabled}>
        <LiveMetrics snap={props.metrics} />
      </Show>
    </Page>
  );
}
