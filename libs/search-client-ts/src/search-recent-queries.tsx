import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { HistoryIcon } from '@pkgs/ui-root-client-ts/icons';
import { MenuList } from '@pkgs/ui-root-client-ts/menu-list';
import { MenuRow } from '@pkgs/ui-root-client-ts/menu-row';
import { Action } from '@pkgs/ui-root-client-ts/semantic-action';
import { Heading } from '@pkgs/ui-root-client-ts/semantic-content';
import { StackHorizontal, StackVertical } from '@pkgs/ui-root-client-ts/stack';
import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';

const ROW_ICON_SIZE = 'md';

export function SearchRecentQueries(props: {
  readonly queries: readonly string[];
  readonly onSelect: (query: string) => void;
  readonly onClear: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Show when={props.queries.length > 0}>
      <StackVertical gap="xs">
        <StackHorizontal align="center" justify="between">
          <Heading purpose="section">
            <Trans>Recent</Trans>
          </Heading>
          <Action
            scope="item"
            purpose="support"
            label={t`Clear`}
            run={props.onClear}
          />
        </StackHorizontal>
        <MenuList>
          <For each={props.queries}>
            {(query) => (
              <MenuRow
                title={query}
                leading={<HistoryIcon size={ROW_ICON_SIZE} />}
                onClick={() => props.onSelect(query)}
                dataSet={{ sensitive: 'true' }}
              />
            )}
          </For>
        </MenuList>
      </StackVertical>
    </Show>
  );
}
