import { useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { useContentGame } from '@product/puzzle-draft-client/game-context';
import type { JSX } from '@solidjs/web';
import { Match, Show, Switch } from 'solid-js';
import type { PuzzlePackAttemptHint } from './puzzle-pack-attempt-hint';
import { PuzzlePackAttemptNextButton } from './puzzle-pack-attempt-next';
import {
  PuzzlePackAttemptRestart,
  type PuzzlePackAttemptRestartTools,
} from './puzzle-pack-attempt-restart';
import type { AttemptPack } from './puzzle-pack-attempt-standing';
import type { useContentAttemptChange } from './use-puzzle-pack-attempt-change';

function HintButton(props: { hint: PuzzlePackAttemptHint }): JSX.Element {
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

type AttemptWriter = ReturnType<typeof useContentAttemptChange>;
type AttemptMoves = { complete: boolean; canUndo: boolean; canRedo: boolean };

function MoveHistoryCommands(props: {
  writer: AttemptWriter;
  progress: AttemptMoves | null;
  locked: boolean;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <>
      <Action
        purpose="alternative"
        label={t`Undo`}
        task="undo-move"
        disabled={props.locked || !props.progress?.canUndo}
        run={() => props.writer.execute({ kind: 'undo' })}
        dataSet={{ testid: 'content-undo' }}
      />
      <Action
        purpose="alternative"
        label={t`Redo`}
        task="redo-move"
        disabled={props.locked || !props.progress?.canRedo}
        run={() => props.writer.execute({ kind: 'redo' })}
        dataSet={{ testid: 'content-redo' }}
      />
    </>
  );
}

/**
 * The board's own commands: undo and redo of the attempt's moves, restart,
 * and the hint or, once solved, the step onward in its place.
 */
export function PuzzlePackAttemptControls(props: {
  writer: AttemptWriter;
  restart: PuzzlePackAttemptRestartTools;
  progress: AttemptMoves | null;
  /**
   * The puzzle itself cannot be read: no command here can help. A change
   * still being saved locks nothing: commands queue behind it.
   */
  unreadable: boolean;
  hint?: PuzzlePackAttemptHint | undefined;
  pack?: AttemptPack;
}): JSX.Element {
  const { t } = useLingui();
  const game = useContentGame();
  const locked = () => props.unreadable;
  return (
    <Section purpose="commands">
      <Show when={game.content.history === 'snapshots'}>
        <MoveHistoryCommands
          writer={props.writer}
          progress={props.progress}
          locked={locked()}
        />
      </Show>
      <Switch
        fallback={
          <Show when={props.hint}>
            {(hint) => <HintButton hint={hint()} />}
          </Show>
        }
      >
        <Match when={props.pack?.complete}>
          <Action
            purpose="primary"
            label={t`Next pack`}
            task="advance"
            run={() =>
              game.openPacks ? game.openPacks() : game.open({ kind: 'library' })
            }
            dataSet={{ testid: 'content-next-pack' }}
          />
        </Match>
        <Match when={props.pack?.next}>
          {(item) => <PuzzlePackAttemptNextButton item={item()} />}
        </Match>
      </Switch>
      <PuzzlePackAttemptRestart tools={props.restart} disabled={locked()} />
    </Section>
  );
}
