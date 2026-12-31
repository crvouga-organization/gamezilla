import { useLingui } from '@platform/lingui-solid-client/macro';
import type { JSX } from '@solidjs/web';
import { type Accessor, onSettled, Show, untrack } from 'solid-js';
import { GameActionBar } from '../game-action-bar/index';
import styles from '../game-session-layout/command-bar.module.css';
import { usePlayClock } from '../play-clock';

export function MoveReview(props: {
  testId: string;
  describe: (action: string) => string;
  children: (clock: ReturnType<typeof usePlayClock>) => {
    board: JSX.Element;
    pending: Accessor<string | null>;
    confirm: () => void;
    cancel: () => void;
  };
}): JSX.Element {
  const clock = usePlayClock();
  const move = untrack(() => props.children(clock));
  return (
    <>
      {move.board}
      <Show when={move.pending()}>
        {(action) => (
          <MoveDecision
            testId={props.testId}
            move={props.describe(action())}
            confirm={move.confirm}
            cancel={move.cancel}
          />
        )}
      </Show>
    </>
  );
}

function MoveDecision(props: {
  testId: string;
  move: string;
  confirm: () => void;
  cancel: () => void;
}): JSX.Element {
  const { t } = useLingui();
  let row: HTMLDivElement | undefined;
  onSettled(() => {
    const previous = row?.ownerDocument.activeElement;
    const dismiss = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      props.cancel();
    };
    const buttons = row?.querySelectorAll('button') ?? [];
    for (const button of buttons) button.addEventListener('keydown', dismiss);
    row
      ?.querySelector<HTMLElement>('[data-action="confirm"]')
      ?.focus({ preventScroll: true });
    return () => {
      for (const button of buttons)
        button.removeEventListener('keydown', dismiss);
      if (
        previous instanceof HTMLElement &&
        previous.isConnected &&
        row?.contains(previous.ownerDocument.activeElement)
      )
        previous.focus({ preventScroll: true });
    };
  });
  return (
    <div class={styles['moveDecision']} role="group" ref={row}>
      <GameActionBar
        aria-label={t`Review your move`}
        items={[
          {
            id: 'cancel',
            label: t`Cancel`,
            testId: props.testId + '-cancel',
            onPress: props.cancel,
          },
          {
            id: 'confirm',
            icon: 'check',
            emphasis: 'primary',
            label: t`Confirm ${props.move}`,
            testId: props.testId + '-confirm',
            onPress: props.confirm,
          },
        ]}
      />
    </div>
  );
}
