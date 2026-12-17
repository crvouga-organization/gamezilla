import type { ContentAttempt } from '@libs/game-puzzle-shared-ts/attempt-types';
import { useContentGame } from '@libs/puzzle-draft-client-ts/game-context';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { JSX } from '@solidjs/web';
import { Match, Show, Switch } from 'solid-js';
import type { ContentAttemptHint } from './content-attempt-hint';
import {
  ContentAttemptNextButton,
  useNextPuzzle,
  usePackCompleted,
} from './content-attempt-next';
import {
  ContentAttemptRestart,
  type ContentAttemptRestartTools,
} from './content-attempt-restart';
import type { useContentAttemptChange } from './use-content-attempt-change';

function HintButton(props: { hint: ContentAttemptHint }): JSX.Element {
  const { t } = useLingui();
  return (
    <Action
      purpose="alternative"
      label={t`Hint`}
      task="request-hint"
      disabled={props.hint.disabled()}
      run={() => props.hint.run()}
      dataSet={{ testid: 'content-hint' }}
    />
  );
}

function SolvedStep(props: {
  attempt: ContentAttempt;
  hint: ContentAttemptHint | undefined;
}): JSX.Element {
  const { t } = useLingui();
  const game = useContentGame();
  const solved = () => true;
  const next = useNextPuzzle(() => props.attempt, solved);
  const packCompleted = usePackCompleted(() => props.attempt, solved);
  return (
    <Switch
      fallback={
        <Show when={props.hint}>{(hint) => <HintButton hint={hint()} />}</Show>
      }
    >
      <Match when={packCompleted()}>
        <Action
          label={t`Next pack`}
          task="advance"
          run={() =>
            game.openPacks ? game.openPacks() : game.open({ kind: 'library' })
          }
          dataSet={{ testid: 'content-next-pack' }}
        />
      </Match>
      <Match when={next()}>
        <ContentAttemptNextButton attempt={props.attempt} complete />
      </Match>
    </Switch>
  );
}

/**
 * The board's own commands: undo and redo of the attempt's moves, restart,
 * and the hint or, once solved, the step onward in its place.
 */
export function ContentAttemptControls(props: {
  writer: ReturnType<typeof useContentAttemptChange>;
  restart: ContentAttemptRestartTools;
  progress: { complete: boolean; canUndo: boolean; canRedo: boolean } | null;
  /**
   * The puzzle itself cannot be read: no command here can help. A change
   * still being saved locks nothing: commands queue behind it.
   */
  unreadable: boolean;
  hint?: ContentAttemptHint | undefined;
  /** The attempt, once its puzzle is solved. */
  solved?: ContentAttempt | undefined;
}): JSX.Element {
  const { t } = useLingui();
  const game = useContentGame();
  const locked = () => props.unreadable;
  return (
    <Section purpose="commands">
      <Show when={game.content.history === 'snapshots'}>
        <Action
          purpose="alternative"
          label={t`Undo`}
          task="undo-move"
          disabled={locked() || !props.progress?.canUndo}
          run={() => props.writer.execute({ kind: 'undo' })}
          dataSet={{ testid: 'content-undo' }}
        />
        <Action
          purpose="alternative"
          label={t`Redo`}
          task="redo-move"
          disabled={locked() || !props.progress?.canRedo}
          run={() => props.writer.execute({ kind: 'redo' })}
          dataSet={{ testid: 'content-redo' }}
        />
      </Show>
      <Show
        when={props.solved}
        fallback={
          <Show when={props.hint}>
            {(hint) => <HintButton hint={hint()} />}
          </Show>
        }
      >
        {(attempt) => <SolvedStep attempt={attempt()} hint={props.hint} />}
      </Show>
      <ContentAttemptRestart tools={props.restart} disabled={locked()} />
    </Section>
  );
}
