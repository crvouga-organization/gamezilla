import { useContentGame } from '@libs/puzzle-draft-client-ts/game-context';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { JSX } from '@solidjs/web';
import { Match, Show, Switch } from 'solid-js';
import type { ContentAttemptHint } from './content-attempt-hint';
import { ContentAttemptNextButton } from './content-attempt-next';
import {
  ContentAttemptRestart,
  type ContentAttemptRestartTools,
} from './content-attempt-restart';
import type { AttemptPack } from './content-attempt-standing';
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

function ContentAttemptHistoryControls(props: {
  writer: ReturnType<typeof useContentAttemptChange>;
  progress: { canUndo: boolean; canRedo: boolean } | null;
  locked: boolean;
}): JSX.Element {
  const { t } = useLingui();
  const game = useContentGame();
  return (
    <Show when={game.content.history === 'snapshots'}>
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
    </Show>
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
  pack?: AttemptPack;
}): JSX.Element {
  const { t } = useLingui();
  const game = useContentGame();
  const locked = () => props.unreadable;
  return (
    <Section purpose="commands">
      <ContentAttemptHistoryControls
        writer={props.writer}
        progress={props.progress}
        locked={locked()}
      />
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
          {(item) => <ContentAttemptNextButton item={item()} />}
        </Match>
      </Switch>
      <ContentAttemptRestart tools={props.restart} disabled={locked()} />
    </Section>
  );
}
