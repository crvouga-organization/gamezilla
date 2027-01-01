import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Field } from '@platform/ui-semantic-client/semantic-field';
import type { JSX } from '@solidjs/web';
import { createMemo, For, Show } from 'solid-js';
import type { SavedVariation } from './analysis-notebook';
import { type AnalysisLine, variationPreview } from './companion-analysis';

function folded(value: string) {
  return value
    .normalize('NFC')
    .toLowerCase()
    .replace(/[\s·]+/g, ' ')
    .trim();
}

function searchText(line: AnalysisLine, entry: SavedVariation) {
  const { index, before, actions } = entry;
  const text = Object.values(entry.notes ?? {}).map(folded);
  if (line.source.moves[index]?.before === before) {
    const moves = variationPreview(line.source, index, actions, true);
    if (moves) text.push(folded(moves));
  }
  return text;
}

export function NotebookSearch(props: {
  entries: readonly SavedVariation[];
  line: AnalysisLine;
  query: string;
  edit: (query: string) => void;
  children: (entry: SavedVariation) => JSX.Element;
}) {
  const term = createMemo(() => folded(props.query));
  const searching = createMemo(() => !!term());
  const index = createMemo(() =>
    searching()
      ? props.entries.map((entry) => searchText(props.line, entry))
      : []
  );
  const results = createMemo(() => {
    const needle = term();
    if (!needle) return props.entries;
    return props.entries.filter((_, i) =>
      index()[i]?.some((text) => text.includes(needle))
    );
  });
  return (
    <>
      <Field
        meaning="search"
        accessibleName={t`Search saved lines`}
        placeholder={t`Moves or private notes`}
        value={props.query}
        onEdit={props.edit}
        dataSet={{ testid: 'companion-line-search', sensitive: 'true' }}
      />
      <Show when={props.query}>
        <Action
          scope="item"
          purpose="support"
          label={t`Clear search`}
          run={() => props.edit('')}
          dataSet={{ testid: 'companion-line-search-clear' }}
        />
      </Show>
      <For
        each={results()}
        fallback={
          <Narrative
            purpose="metadata"
            update="event"
            testId="companion-line-search-empty"
          >
            <Trans>No matching saved lines</Trans>
          </Narrative>
        }
      >
        {props.children}
      </For>
    </>
  );
}
