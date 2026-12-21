import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createContext,
  createEffect,
  createSignal,
  onCleanup,
  Show,
  useContext,
} from 'solid-js';

type Refusal = { readonly owner: object; readonly reason: string };

type RefusalDesk = {
  readonly show: (owner: object, reason: string) => void;
  readonly drop: (owner: object) => void;
};

export const BoardRefusalDesk = createContext<RefusalDesk | null>(null);

export function createBoardRefusals(): {
  readonly desk: RefusalDesk;
  readonly reason: Accessor<string | null>;
} {
  const [shown, setShown] = createSignal<Refusal | null>(null);
  return {
    desk: {
      show: (owner, reason) => setShown({ owner, reason }),
      drop: (owner) => setShown((now) => (now?.owner === owner ? null : now)),
    },
    reason: () => shown()?.reason ?? null,
  };
}

function DeskRefusal(props: {
  readonly desk: RefusalDesk;
  readonly reason: string;
}): JSX.Element {
  const owner = {};
  createEffect(
    () => props.reason,
    (reason) => {
      props.desk.show(owner, reason);
    }
  );
  onCleanup(() => props.desk.drop(owner));
  return null;
}

/**
 * `BoardRefusal` -- the one way a board says why a move was refused
 * (`That wall would block every path.`). Render it anywhere inside the board
 * while the refusal stands and remove it when the next move is made. On a
 * stage it is drawn in the board's feedback line, which every viewport shows
 * and a screen reader hears, never in guidance that a phone hides; outside a
 * stage it is a status line where it was written.
 *
 * @example
 * ```tsx
 * <Show when={refusal()}>{(reason) => <BoardRefusal reason={reason()} />}</Show>
 * ```
 */
export function BoardRefusal(props: { readonly reason: string }): JSX.Element {
  const desk = useContext(BoardRefusalDesk);
  return (
    <Show
      when={desk}
      fallback={
        <p class="text textCaption" role="status" data-board-refusal="">
          {props.reason}
        </p>
      }
    >
      {(found) => <DeskRefusal desk={found()} reason={props.reason} />}
    </Show>
  );
}
