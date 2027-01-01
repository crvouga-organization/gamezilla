import { t } from '@lingui/core/macro';
import { assert } from '@platform/assert-shared/singleton';
import { VisuallyHidden } from '@platform/ui-client/visually-hidden';
import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';
import styles from './disc-drop-board.module.css';
import type { DiscDropBoardProps } from './index';

function resultCaption(board: DiscDropBoardProps): string {
  if (board.lastCell === undefined) {
    const count = board.cells.filter((cell) => cell !== 0).length;
    return t`Discs on board · ${count}`;
  }
  assert.positiveInteger(board.columns, 'rack columns must be positive');
  const column = (board.lastCell % board.columns) + 1;
  return t`Last move · Column ${column}`;
}

/** Keep the rack still when focus changes from the result to a column. */
export function RackGuide(props: {
  id: string;
  text: string | undefined;
  board: DiscDropBoardProps;
}): JSX.Element {
  const caption = createMemo(() =>
    props.text && props.board.finished && props.board.numbered
      ? resultCaption(props.board)
      : undefined
  );
  const testId = () => `${props.board.testId}-keyboard-help`;
  return (
    <Show when={props.text} keyed>
      {(text) => (
        <Show
          when={caption()}
          fallback={
            <p
              id={props.id}
              class={`${styles['keyboardHelp']} text textCaption`}
              data-testid={testId()}
            >
              {text}
            </p>
          }
        >
          {(last) => (
            <>
              <VisuallyHidden id={props.id}>
                {last()}. {text}
              </VisuallyHidden>
              <div class={styles['reviewGuide']} aria-hidden="true">
                <span data-testid={`${props.board.testId}-result-caption`}>
                  {last()}
                </span>
                <span data-testid={testId()}>
                  {t`Inspect · 1–${props.board.columns} or ← →`}
                </span>
              </div>
            </>
          )}
        </Show>
      )}
    </Show>
  );
}
