import { useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import type { ContentAttempt } from '@product/game-puzzle-shared/attempt-types';
import { useContentGame } from '@product/puzzle-draft-client/game-context';
import { usePuzzlePacksLibraryState } from '@product/puzzle-draft-client/puzzle-packs-library-context';
import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';
import type { AttemptPack } from './puzzle-pack-attempt-standing';
import {
  PackPlayFailure,
  PackPlayFailureNotice,
} from './puzzle-pack-play-failure';
import { nextPackAfter } from './puzzle-packs';
import { useContentPlay } from './use-content-play';

export function useNextPack(packRevisionId: () => string | null) {
  const game = useContentGame();
  const data = usePuzzlePacksLibraryState();
  return createMemo(() => {
    const id = packRevisionId();
    return id === null
      ? null
      : nextPackAfter({
          content: data.content(),
          play: data.play(),
          gameId: game.id,
          packRevisionId: id,
        });
  });
}

/**
 * On the board of a solved pack puzzle, the one filled command: straight
 * onto the pack's next unfinished puzzle's board.
 */
export function PuzzlePackAttemptNextButton(props: {
  item: AttemptPack['next'];
}): JSX.Element {
  const { t } = useLingui();
  const player = useContentPlay();
  return (
    <>
      <Show when={props.item}>
        {(item) => (
          <Action
            purpose="primary"
            label={t`Next puzzle`}
            task="advance"
            name={t`Next puzzle: ${item().title}`}
            disabled={player.starting() !== null}
            run={() => player.play(item().revisionId, item().packRevisionId)}
            dataSet={{ testid: 'content-board-next-puzzle' }}
          />
        )}
      </Show>
      <PackPlayFailureNotice
        failure={player.failure()?.message ?? null}
        onRetry={player.retry}
      />
    </>
  );
}

export function DailyPuzzleDone(): JSX.Element {
  const { t } = useLingui();
  const game = useContentGame();
  return (
    <Action
      purpose="primary"
      label={t`Done`}
      run={() => game.open({ kind: 'library' })}
      dataSet={{ testid: 'puzzle-pack-daily-done' }}
    />
  );
}

function NextPackButton(): JSX.Element {
  const { t } = useLingui();
  const game = useContentGame();
  return (
    <Action
      purpose="primary"
      scope="step"
      label={t`Next pack`}
      task="next-puzzle"
      run={() =>
        game.openPacks ? game.openPacks() : game.open({ kind: 'library' })
      }
      dataSet={{ testid: 'content-next-pack' }}
    />
  );
}

function PackOverviewButton(props: { attempt: ContentAttempt }): JSX.Element {
  const { t } = useLingui();
  const game = useContentGame();
  return (
    <Show when={props.attempt.pack_revision_id}>
      {(id) => (
        <Action
          scope="step"
          purpose="alternative"
          label={t`Pack overview`}
          task="coordinates"
          dataSet={{ testid: 'content-return-pack' }}
          run={() =>
            game.open({
              kind: 'edition',
              revisionId: id(),
              packRevisionId: null,
            })
          }
        />
      )}
    </Show>
  );
}

function ReturnToBuilderButton(props: { documentId: string }): JSX.Element {
  const { t } = useLingui();
  const game = useContentGame();
  return (
    <Action
      scope="step"
      purpose="alternative"
      label={t`Return to builder`}
      task="return"
      run={() => game.open({ kind: 'builder', documentId: props.documentId })}
      dataSet={{ testid: 'content-return-builder' }}
    />
  );
}

/**
 * An attempt's way on, on its progress screen: a pack puzzle's next
 * puzzle (once this one is solved, the one filled command) or, with the
 * pack finished, the packs to choose the next from, and the pack's overview,
 * or a playtest's way back to its builder.
 */
export function PuzzlePackAttemptNext(props: {
  attempt: ContentAttempt;
  pack: AttemptPack;
}): JSX.Element {
  const { t } = useLingui();
  const player = useContentPlay();
  return (
    <>
      <Show when={props.attempt.mode === 'playtest'}>
        <ReturnToBuilderButton documentId={props.attempt.puzzle_id} />
      </Show>
      <Show when={props.pack.next}>
        {(item) => (
          <Action
            purpose="primary"
            scope="step"
            label={t`Next puzzle: ${item().title}`}
            task="next-puzzle"
            disabled={player.starting() !== null}
            run={() => player.play(item().revisionId, item().packRevisionId)}
            dataSet={{ testid: 'content-next-puzzle' }}
          />
        )}
      </Show>
      <PackPlayFailure
        failure={player.failure()?.message ?? null}
        onRetry={player.retry}
      />
      <Show when={props.pack.complete}>
        <NextPackButton />
      </Show>
      <PackOverviewButton attempt={props.attempt} />
    </>
  );
}
