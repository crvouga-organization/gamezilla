import { OpeningHandles as Handles } from '@libs/test-ids-shared-ts/opening-handles';
import { present } from '@pkgs/assert-root-shared-ts/present';
import {
  PlayShelf,
  type PlayShelfProps,
} from '@pkgs/collab-ui-client-ts/play-shelf';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, Show } from 'solid-js';
import { startsAs, useQuickPlayGames } from './quick-play-games';
import type { QuickPlayKind } from './quick-play-kind';

export type QuickPlayShelfViewProps = {
  /** The game on its way open, marked busy. */
  readonly opening?: string | undefined;
  readonly meanwhile?: PlayShelfProps['meanwhile'];
  /** Something is about to be played: get the rest ready. */
  readonly onPrepare?: (() => void) | undefined;
  readonly onChooseKind?: ((kind: QuickPlayKind) => void) | undefined;
  readonly onPlay: (
    game: string,
    kind: QuickPlayKind,
    chosen: QuickPlayKind
  ) => void;
};

/**
 * The games on home, one press from a board. The page printed for a first
 * visit, the cold start and the running app all draw this same shelf, so
 * nothing moves as one takes over from another.
 */
export function QuickPlayShelfView(
  props: QuickPlayShelfViewProps
): JSX.Element {
  const listed = useQuickPlayGames();
  const [chosen, setChosen] = createSignal<QuickPlayKind>('computer');
  let latest: QuickPlayKind = 'computer';
  const games = createMemo(() =>
    listed().map((game) => ({
      key: game.id,
      name: game.name,
      starts: startsAs(game, chosen()),
      testId: Handles.quickPlay(game.id),
    }))
  );
  return (
    <Show when={games().length > 0}>
      <PlayShelf
        games={games()}
        way={chosen()}
        onWay={(kind) => {
          latest = kind;
          setChosen(kind);
          props.onChooseKind?.(kind);
        }}
        wayTestId={Handles.quickPlayWith}
        opening={props.opening}
        meanwhile={props.meanwhile}
        onPrepare={props.onPrepare}
        onPlay={(id) => {
          const game = present(
            listed().find((candidate) => candidate.id === id),
            'a game on the shelf'
          );
          const kind = startsAs(game, latest);
          if (kind !== null) props.onPlay(id, kind, latest);
        }}
      />
    </Show>
  );
}
