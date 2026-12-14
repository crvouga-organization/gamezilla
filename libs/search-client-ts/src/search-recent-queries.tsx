import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import {
  Collection,
  Entry,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { Heading } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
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
            scope="item"
            purpose="support"
            label={t`Clear`}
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
