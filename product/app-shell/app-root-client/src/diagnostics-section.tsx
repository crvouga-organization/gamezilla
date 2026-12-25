import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import type { Href } from '@platform/ui-semantic-client/semantic-navigation';
import type { JSX } from '@solidjs/web';
import { type Accessor, For } from 'solid-js';

type TroubleshootingRow = {
  readonly title: string;
  readonly caption: string;
  readonly value?: string | undefined;
  readonly topic: 'synchronize' | 'configuration' | 'performance';
  readonly href: Href;
  readonly testid: string;
};

export type DiagnosticsSectionProps = {
  /** Whether the performance monitor is on, shown on its row. */
  readonly perfEnabled: boolean;
  /** Open a diagnostics screen. */
  readonly onNavigate: (href: Href) => void;
};

function useTroubleshootingRows(
  props: DiagnosticsSectionProps
): Accessor<readonly TroubleshootingRow[]> {
  const { t } = useLingui();
  return () => [
    {
      title: t`Sync`,
      caption: t`Whether your changes are saved`,
      topic: 'synchronize',
      href: '/more/sync',
      testid: 'settings-sync',
    },
    {
      title: t`App configuration`,
      caption: t`Settings from the server`,
      topic: 'configuration',
      href: '/more/client-config',
      testid: 'settings-client-config',
    },
    {
      title: t`Performance`,
      caption: t`Frame rate and responsiveness`,
      value: props.perfEnabled ? t`On` : t`Off`,
      topic: 'performance',
      href: '/more/performance',
      testid: 'settings-performance',
    },
  ];
}

export function DiagnosticsSection(
  props: DiagnosticsSectionProps
): JSX.Element {
  const rows = useTroubleshootingRows(props);
  return (
    <Collection scope="topic" title={<Trans>Troubleshooting</Trans>}>
      <For each={rows()} keyed={(row) => row.testid}>
        {(row) => (
          <Entry
            behavior="visit"
            title={row().title}
            description={row().caption}
            value={row().value}
            topic={row().topic}
            href={row().href}
            navigate={props.onNavigate}
            dataSet={{ testid: row().testid }}
          />
        )}
      </For>
    </Collection>
  );
}
