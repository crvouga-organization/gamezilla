import { useContentGame } from '@libs/puzzle-draft-client-ts/game-context';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import {
  LightbulbIcon,
  RedoIcon,
  UndoIcon,
} from '@pkgs/ui-root-client-ts/icons';
import { Action } from '@pkgs/ui-root-client-ts/semantic-action';
import { StackHorizontal } from '@pkgs/ui-root-client-ts/stack';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import type { ContentAttemptHint } from './content-attempt-hint';
import {
  ContentAttemptRestart,
  type ContentAttemptRestartTools,
} from './content-attempt-restart';
import type { useContentAttemptChange } from './use-content-attempt-change';

const UNDO_SHORTCUTS = ['z', 'u', 'mod+z'] as const;
const REDO_SHORTCUTS = ['y', 'shift+z', 'mod+shift+z', 'mod+y'] as const;

const HINT_SHORTCUTS = ['h'] as const;

function HintButton(props: { hint: ContentAttemptHint }): JSX.Element {
  const { t } = useLingui();
  return (
    <Action
      purpose="alternative"
      label={t`Hint`}
      icon={LightbulbIcon}
      keyHint="H"
      shortcuts={HINT_SHORTCUTS}
      shortcutDescription="H"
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
    <StackHorizontal gap="sm" wrap shrink>
      <Show when={game.content.history === 'snapshots'}>
        <Action
          purpose="alternative"
          label={t`Undo`}
          icon={UndoIcon}
          keyHint="Z"
          shortcuts={UNDO_SHORTCUTS}
          shortcutRepeat
          shortcutDescription="Z U Control+Z Meta+Z"
          disabled={locked() || !props.progress?.canUndo}
          run={() => props.writer.execute({ kind: 'undo' })}
          dataSet={{ testid: 'content-undo' }}
        />
        <Action
          purpose="alternative"
          label={t`Redo`}
          icon={RedoIcon}
          keyHint="Y"
          shortcuts={REDO_SHORTCUTS}
          shortcutRepeat
          shortcutDescription="Y Shift+Z Control+Shift+Z Meta+Shift+Z Control+Y Meta+Y"
          disabled={locked() || !props.progress?.canRedo}
          run={() => props.writer.execute({ kind: 'redo' })}
          dataSet={{ testid: 'content-redo' }}
        />
      </Show>
      <Show when={props.hint}>{(hint) => <HintButton hint={hint()} />}</Show>
      <ContentAttemptRestart tools={props.restart} disabled={locked()} />
    </StackHorizontal>
  );
}
