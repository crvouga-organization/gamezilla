import { useContentGame } from '@libs/puzzle-draft-client-ts/game-context';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import type { ContentAttemptHint } from './content-attempt-hint';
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

/** The board's own commands: undo and redo of the attempt's moves, and restart. */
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
      <Show when={props.hint}>{(hint) => <HintButton hint={hint()} />}</Show>
      <ContentAttemptRestart tools={props.restart} disabled={locked()} />
    </Section>
  );
}
