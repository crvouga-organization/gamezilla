import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import { Heading } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';

export function SearchRecentQueries(props: {
  readonly queries: readonly string[];
  readonly onSelect: (query: string) => void;
  readonly onClear: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Show when={props.queries.length > 0}>
      <Section purpose="sequence">
        <Section purpose="collectionTitle">
          <Heading purpose="section">
            <Trans>Recent</Trans>
          </Heading>
          <Action
            scope="task"
            purpose="support"
            label={t`Clear`}
            name={t`Clear recent searches`}
            run={props.onClear}
          />
        </Section>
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
      </Section>
    </Show>
  );
}
