import { useOptionalTimers } from '@platform/clock-client/solid';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { Button } from '@platform/ui-client/button';
import { IconButton } from '@platform/ui-client/icon-button';
import { ListIcon } from '@platform/ui-client/icons';
import { Popover } from '@platform/ui-client/popover';
import type { JSX } from '@solidjs/web';
import { createEffect, createSignal, Show, untrack } from 'solid-js';
import styles from './game-screen.module.css';

export type MoveMenuProps = {
  count: number;
  latest: string | undefined;
  review: (() => void) | undefined;
  testId: string;
  history?: (() => void) | undefined;
  children: JSX.Element;
};
function useMoveNotice(props: MoveMenuProps) {
  const timers = useOptionalTimers();
  const [open, setOpen] = createSignal(false);
  const [notice, announce] = createSignal('');
  let previous = untrack(() => props.count);
  createEffect(
    () => props.count,
    (count) => {
      const advanced = count > previous;
      previous = count;
      const move = untrack(() => props.latest);
      if (!advanced || !move || !timers || untrack(open)) {
        announce('');
        return;
      }
      announce(move);
      const handle = timers.setTimeout(() => announce(''), 2000);
      return () => timers.clearTimeout(handle);
    }
  );
  return { open, setOpen, notice, announce };
}

export function BoardMoves(props: MoveMenuProps): JSX.Element {
  const { t } = useLingui();
  const { open, setOpen, notice, announce } = useMoveNotice(props);
  return (
    <div class={styles['moves']}>
      <span class={styles['notice']} role="status" aria-atomic="true">
        {notice()}
      </span>
      <Popover
        label={props.history ? t`Game history` : t`Move history`}
        placement="bottom-end"
        open={open()}
        onOpenChange={(value) => {
          setOpen(value);
          announce('');
        }}
        trigger={(trigger) => (
          <IconButton
            label={props.history ? t`Game history` : t`Move history`}
            tooltipFloating
            aria-haspopup={trigger['aria-haspopup']}
            aria-expanded={trigger['aria-expanded']}
            onClick={trigger.onPress}
            dataSet={{ testid: 'board-moves' }}
          >
            <ListIcon size="md" tone="default" />
          </IconButton>
        )}
      >
        <div class={styles['movePanel']}>
          {props.children}
          <MenuActions {...props} close={() => setOpen(false)} />
        </div>
      </Popover>
    </div>
  );
}

function MenuActions(
  props: MoveMenuProps & { close: () => void }
): JSX.Element {
  const { t } = useLingui();
  const run = (action: () => void) => {
    props.close();
    action();
  };
  return (
    <>
      <Show when={props.review}>
        {(review) => (
          <Button
            title={t`Review moves`}
            variant="outline"
            onClick={() => run(review())}
            dataSet={{ testid: props.testId }}
          />
        )}
      </Show>
      <Show when={props.history}>
        {(history) => (
          <Button
            title={t`History and stats`}
            variant="ghost"
            onClick={() => run(history())}
            dataSet={{ testid: 'game-session-history-stats' }}
          />
        )}
      </Show>
    </>
  );
}
