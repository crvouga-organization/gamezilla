import { t } from '@lingui/core/macro';
import { assert } from '@platform/assert-shared/singleton';
import { VisuallyHidden } from '@platform/ui-client/visually-hidden';
import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';
import styles from './disc-drop-board.module.css';
import type { DiscDropBoardProps } from './index';

function selectedColumn(
  board: DiscDropBoardProps,
  target: number | null
): number | undefined {
  assert.positiveInteger(board.columns, 'rack columns must be positive');
  if (board.chosen == null || target === null) return undefined;
  return target % board.columns === board.chosen ? board.chosen + 1 : undefined;
}

function confirmation(
  board: DiscDropBoardProps,
  target: number | null
): string {
  const column = selectedColumn(board, target);
  if (column !== undefined) {
    return board.popMode
      ? t`Confirm pop · Column ${column}`
      : t`Confirm drop · Column ${column}`;
  }
  return board.popMode ? t`Select twice to pop` : t`Select twice to drop`;
}

function rackCaption(board: DiscDropBoardProps, target: number | null): string {
  assert.positiveInteger(board.columns, 'rack columns must be positive');
  if (board.interactive && board.confirming) return confirmation(board, target);
  if (board.lastCell === undefined) {
    const count = board.cells.filter((cell) => cell !== 0).length;
    if (board.interactive && count === 0) return t`Choose a column`;
    return t`Discs on board · ${count}`;
  }
  const column = (board.lastCell % board.columns) + 1;
  return t`Last move · Column ${column}`;
}

function rackKeys(board: DiscDropBoardProps, target: number | null): string {
  const columns = board.columns;
  if (!board.interactive) return t`Inspect · 1–${columns} or ← →`;
  if (board.confirming) {
    const column = selectedColumn(board, target);
    if (column !== undefined) return t`Enter to confirm · ${column}`;
    return t`1–${columns} or ← → · Enter twice`;
  }
  return board.popMode
    ? t`1–${columns} or ← → · Enter pops`
    : t`1–${columns} or ← → · Enter drops`;
}

/** Keep the rack still when changing between pointer and keyboard. */
export function RackGuide(props: {
  id: string;
  text: string | undefined;
  board: DiscDropBoardProps;
  target: number | null;
}): JSX.Element {
  const caption = createMemo(() =>
    props.text && props.board.numbered
      ? rackCaption(props.board, props.target)
      : undefined
  );
  const description = (line: string, keys: string): string =>
    props.board.interactive ? keys : t`${line}. ${keys}`;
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
          {(line) => (
            <>
              <VisuallyHidden id={props.id}>
                {description(line(), text)}
              </VisuallyHidden>
              <div class={styles['rackGuide']} aria-hidden="true">
                <span data-testid={`${props.board.testId}-rack-caption`}>
                  {line()}
                </span>
                <span data-testid={testId()}>
                  {rackKeys(props.board, props.target)}
                </span>
              </div>
            </>
          )}
        </Show>
      )}
    </Show>
  );
}
