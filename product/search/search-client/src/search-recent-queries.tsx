import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import { Heading } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Alert } from '@platform/ui-semantic-client/semantic-state';
import type { JSX } from '@solidjs/web';
import { For, Match, Show, Switch } from 'solid-js';
import type { HistoryStatus } from './use-search-history';

function HistoryNotice(props: { status: HistoryStatus | undefined }) {
  return (
    <Switch>
      <Match when={props.status === 'clearFailed'}>
        <Alert severity="error">
          <Trans>
            Couldn't clear recent searches on this device. Try again.
          </Trans>
        </Alert>
      </Match>
      <Match when={props.status === 'readFailed'}>
        <Alert severity="error">
          <Trans>
            Couldn't load recent searches. You can still clear them.
          </Trans>
        </Alert>
      </Match>
      <Match when={props.status === 'saveFailed'}>
        <Alert severity="error">
          <Trans>Couldn't save your last search on this device.</Trans>
        </Alert>
      </Match>
    </Switch>
  );
}

export function SearchRecentQueries(props: {
  readonly queries: readonly string[];
  readonly status?: HistoryStatus | undefined;
  readonly onSelect: (query: string) => void;
  readonly onClear: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Section purpose="sequence">
      <Section purpose="collectionTitle">
        <Heading purpose="section">
          <Trans>Recent searches</Trans>
        </Heading>
        <Action
          scope="task"
          purpose="support"
          label={props.status === 'clearing' ? t`Clearing…` : t`Clear`}
          name={t`Clear recent searches`}
          disabled={props.status === 'clearing'}
          run={props.onClear}
        />
      </Section>
      <HistoryNotice status={props.status} />
      <Show when={props.queries.length > 0}>
        <Collection scope="sequence">
          <For each={props.queries}>
            {(query) => (
              <Entry
                behavior="choose"
                title={query}
                topic="recentSearch"
                run={() => props.onSelect(query)}
                dataSet={{ sensitive: 'true' }}
              />
            )}
          </For>
        </Collection>
      </Show>
    </Section>
  );
}
