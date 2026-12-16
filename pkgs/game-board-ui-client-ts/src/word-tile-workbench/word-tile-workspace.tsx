import {
  observeElementResize,
  settleBeforePaint,
} from '@pkgs/ui-root-client-ts/observe-element-resize';
import { createScreenSlot } from '@pkgs/ui-root-client-ts/screen-slot';
import { dataAttrs } from '@pkgs/ui-root-shared-ts/component-id';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  children,
  createSignal,
  onSettled,
  Show,
} from 'solid-js';
import styles from './word-tile-workbench.module.css';

const WIDE_REM = 38;

function heldRoom(element: HTMLElement): number | undefined {
  const region = element.closest<HTMLElement>('[data-game-board]');
  const view = element.ownerDocument.defaultView;
  if (!region || !view) return undefined;
  if (region.closest('[data-game-fixed]'))
    return region.clientHeight - heightBeside(element);
  const scrolls = view.getComputedStyle(region).overflowY;
  return scrolls === 'auto' || scrolls === 'scroll'
    ? region.clientHeight
    : undefined;
}

function heightBeside(element: HTMLElement): number {
  const content = element.closest<HTMLElement>('[data-game-board-content]');
  return content ? content.offsetHeight - element.offsetHeight : 0;
}

function createWorkspaceMeasure(root: () => HTMLElement | undefined): {
  wide: Accessor<boolean>;
  room: Accessor<number | undefined>;
} {
  const [wide, setWide] = createSignal(false);
  const [room, setRoom] = createSignal<number>();
  onSettled(() => {
    const element = root();
    if (!element) return undefined;
    const read = (): number | undefined => {
      const rem =
        Number.parseFloat(
          getComputedStyle(element.ownerDocument.documentElement).fontSize
        ) || 16;
      const held = heldRoom(element);
      setWide(element.getBoundingClientRect().width >= WIDE_REM * rem);
      setRoom(held);
      return held;
    };
    const view = element.ownerDocument.defaultView;
    if (!view) {
      read();
      return undefined;
    }
    const cancelSettle = settleBeforePaint(view, read);
    const stops = [
      element,
      element.closest('[data-game-board]'),
      element.closest('[data-game-board-content]'),
    ]
      .filter((target) => target !== null)
      .map((target) =>
        observeElementResize(target, () => {
          read();
        })
      );
    return () => {
      cancelSettle();
      for (const stop of stops) stop();
    };
  });
  return { wide, room };
}

function WordTileRegions(props: {
  readonly wide: boolean;
  readonly notice: () => JSX.Element;
  readonly board: () => JSX.Element;
  readonly feedback: () => JSX.Element;
  readonly rack: () => JSX.Element;
  readonly actions: () => JSX.Element;
}): JSX.Element {
  return (
    <Show
      when={props.wide}
      fallback={
        <>
          {props.notice()}
          {props.board()}
          <div class={styles['tray']}>
            {props.feedback()}
            {props.rack()}
            {props.actions()}
          </div>
        </>
      }
    >
      {props.notice()}
      {props.board()}
      {props.feedback()}
      {props.rack()}
      {props.actions()}
    </Show>
  );
}

/**
 * One seat's word workspace, in reading order for its layout: the notice,
 * the board, then under it the feedback, the rack and the actions (when
 * wide, the rack beside the actions, right above the player's own seat).
 * The board comes first so it stands at the same place for a player and a
 * watcher, and the game's actions sit under it. Source order always follows
 * what is on screen, so Tab and screen readers move the way the eye does.
 * In a board box its host holds still, the workspace fills the box and
 * sizes its board to the room the rack, actions and feedback leave
 * (`data-fill`), so all of them show without scrolling; on a phone that
 * room is reserved whatever the seat holds, so a watcher's board is the
 * player's size.
 */
export function WordTileWorkspace(props: {
  task?: 'match' | 'puzzle' | undefined;
  notice?: JSX.Element;
  rack: JSX.Element;
  actions?: JSX.Element;
  feedback?: JSX.Element;
  board: JSX.Element;
  /** A finished game: the board is for review, so it takes less room. */
  finished?: boolean;
}): JSX.Element {
  let root: HTMLDivElement | undefined;
  const { wide, room } = createWorkspaceMeasure(() => root);
  const noticeSlot = createScreenSlot(() => props.notice);
  const notice = children(() => (
    <div class={styles['notice']}>{noticeSlot.content()}</div>
  ));
  const rackSlot = createScreenSlot(() => props.rack);
  const rack = children(() => (
    <div class={styles['rack']}>{rackSlot.content()}</div>
  ));
  const actions = children(() => (
    <div class={styles['actions']}>{props.actions}</div>
  ));
  const feedback = children(() => (
    <div class={styles['feedback']}>{props.feedback}</div>
  ));
  const board = children(() => (
    <div class={styles['board']}>{props.board}</div>
  ));
  return (
    <div
      ref={root}
      class={styles['layout']}
      data-word-tile-workspace
      data-board-fits="itself"
      data-task={props.task}
      data-layout={wide() ? 'wide' : 'stacked'}
      data-finished={String(props.finished === true)}
      data-fill={room() === undefined ? undefined : 'true'}
      data-has-notice={noticeSlot.present() ? 'true' : undefined}
      data-has-rack={rackSlot.present() ? 'true' : undefined}
      style={{
        '--word-tile-room': room() === undefined ? undefined : `${room()}px`,
      }}
      {...dataAttrs({ component: 'WordTileWorkspace' })}
    >
      <WordTileRegions
        wide={wide()}
        notice={notice}
        board={board}
        feedback={feedback}
        rack={rack}
        actions={actions}
      />
    </div>
  );
}
