import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import {
  Details,
  Narrative,
  Phrase,
} from '@platform/ui-semantic-client/semantic-content';
import { Page } from '@platform/ui-semantic-client/semantic-page';
import { PreferenceToggle } from '@platform/ui-semantic-client/semantic-selection';
import type { PerfSnapshot } from '@product/app-root-shared/types';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

function LiveMetrics(props: { readonly snap: PerfSnapshot }): JSX.Element {
  const { t } = useLingui();
  const measuring = (): string => t`Measuring…`;
  const frameRate = (): string =>
    props.snap.fps === 0 ? measuring() : String(props.snap.fps);
  const response = (): string => {
    const ms = props.snap.inpMs;
    return ms === null ? measuring() : t`${ms} ms`;
  };

  return (
    <Collection
      scope="topic"
      title={<Trans>Live metrics</Trans>}
      help={
        <Details
          purpose="help"
          title={t`Live metrics`}
          toggleTestId="performance-metrics-help"
        >
          <Narrative purpose="body">
            <Trans>
              About 60 frames per second looks smooth. A response under 200 ms
              feels instant.
            </Trans>
          </Narrative>
        </Details>
      }
      dataSet={{ testid: 'perf-live-metrics' }}
    >
      <Entry
        behavior="read"
        title={t`Frames per second`}
        description={t`How smoothly the screen is drawn`}
        value={frameRate()}
      />
      <Entry
        behavior="read"
        title={t`Slowest response`}
        description={t`From a tap or key press to the screen updating`}
        value={response()}
      />
      <Entry
        behavior="read"
        title={t`Long pauses`}
        description={t`Times the app was busy for over 50 ms`}
        value={String(props.snap.longTaskCount)}
      />
      <Show when={props.snap.longestScript}>
        {(script) => (
          <Entry
            behavior="read"
            title={t`Slowest script`}
            description={<Phrase purpose="diagnostic">{script()}</Phrase>}
          />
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
      onRefresh={false}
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
        help={
          <Details
            purpose="help"
            title={t`Performance monitor`}
            toggleTestId="performance-monitor-help"
          >
            <Narrative purpose="body">
              <Trans>
                Shows frame rate and responsiveness at the top of the screen.
              </Trans>
            </Narrative>
          </Details>
        }
      >
        <PreferenceToggle
          title={t`Performance monitor`}
          topic="monitor"
          value={props.enabled}
          change={props.onEnabledChange}
          switchDataSet={{ testid: 'perf-hud-switch' }}
        />
      </Collection>
      <Show when={props.enabled}>
        <LiveMetrics snap={props.metrics} />
      </Show>
    </Page>
  );
}
