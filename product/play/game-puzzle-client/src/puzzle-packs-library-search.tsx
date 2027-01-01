import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal } from 'solid-js';
import { packSolvedLine } from './puzzle-pack-solved-line';
import type {
  PuzzlePacksHomeScreenViewProps,
  PuzzlePacksLibraryEdition,
} from './puzzle-packs-home-screen-view';
import { puzzleSearch } from './puzzle-search';

export function useLibrarySearch(props: {
  view: PuzzlePacksHomeScreenViewProps;
}) {
  const { t } = useLingui();
  const [query, setQuery] = createSignal('');
  const search = createMemo(() => puzzleSearch(query()));
  function matching(editions: readonly PuzzlePacksLibraryEdition[]) {
    const matches = search();
    return matches
      ? editions.filter((row) =>
          matches(
            [
              row.title,
              row.description,
              row.difficulty,
              row.shared ? t`Solve with friends` : '',
            ].join(' ')
          )
        )
      : editions;
  }
  const bundled = createMemo(() => matching(props.view.bundledPacks));
  const shared = createMemo(() => bundled().find((pack) => pack.shared));
  const starters = createMemo(() => bundled().filter((pack) => !pack.shared));
  const published = createMemo(() => matching(props.view.published));
  return { query, setQuery, search, starters, shared, published };
}

export function SharedPack(props: {
  view: PuzzlePacksHomeScreenViewProps;
  pack: PuzzlePacksLibraryEdition;
}): JSX.Element {
  return (
    <Collection scope="topic">
      <Entry
        topic="playTogether"
        behavior="open"
        title={<Trans>Solve with friends</Trans>}
        description={props.pack.title}
        value={
          props.pack.progress
            ? packSolvedLine(
                props.pack.progress.completed,
                props.pack.progress.total
              )
            : undefined
        }
        run={() => props.view.onOpenEdition(props.pack.id)}
        dataSet={{ testid: `content-bundled-${props.pack.document_id}` }}
      />
    </Collection>
  );
}
