import {
  createFrameResizeObserver,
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

const MAX_DOM_WALK = 256;

function px(value: string): number {
  return Number.parseFloat(value) || 0;
}

function isOutOfFlow(style: CSSStyleDeclaration): boolean {
  return (
    style.display === 'none' ||
    style.position === 'absolute' ||
    style.position === 'fixed'
  );
}

function flowChildren(
  container: HTMLElement,
  view: Window
): readonly HTMLElement[] {
  const items: HTMLElement[] = [];
  const stack: Element[] = Array.from(container.children).reverse();
  for (let steps = 0; steps < MAX_DOM_WALK && stack.length > 0; steps++) {
    const child = stack.pop();
    if (!(child instanceof HTMLElement)) continue;
    const style = view.getComputedStyle(child);
    if (isOutOfFlow(style)) continue;
    if (style.display === 'contents')
      stack.push(...Array.from(child.children).reverse());
    else items.push(child);
  }
  return items;
}

function layoutParentOf(
  node: HTMLElement,
  stopAt: HTMLElement,
  view: Window
): HTMLElement | null {
  let parent: HTMLElement | null = node.parentElement;
  for (let depth = 0; depth < MAX_DOM_WALK && parent !== null; depth++) {
    if (
      parent === stopAt ||
      view.getComputedStyle(parent).display !== 'contents'
    )
      return parent;
    parent = parent.parentElement;
  }
  return parent;
}

function outerHeight(item: HTMLElement, view: Window): number {
  const style = view.getComputedStyle(item);
  return item.offsetHeight + px(style.marginTop) + px(style.marginBottom);
}

function verticalSiblingsHeight(
  parent: HTMLElement,
  current: HTMLElement,
  style: CSSStyleDeclaration,
  view: Window
): number {
  if (style.display.includes('flex') && style.flexDirection.startsWith('row'))
    return 0;
  const items = flowChildren(parent, view);
  let total = Math.max(0, items.length - 1) * px(style.rowGap);
  for (const item of items) {
    if (item !== current) total += outerHeight(item, view);
  }
  return total;
}

function verticalChrome(style: CSSStyleDeclaration): number {
  return (
    px(style.paddingTop) +
    px(style.paddingBottom) +
    px(style.borderTopWidth) +
    px(style.borderBottomWidth)
  );
}

function heldRoom(element: HTMLElement): number | undefined {
  const region = element.closest<HTMLElement>('[data-game-board]');
  const view = element.ownerDocument.defaultView;
  if (!region || !view) return undefined;
  if (region.closest('[data-game-fixed]'))
    return Math.max(0, region.clientHeight - heightBeside(element, view));
  const scrolls = view.getComputedStyle(region).overflowY;
  return scrolls === 'auto' || scrolls === 'scroll'
    ? region.clientHeight
    : undefined;
}

function heightBeside(element: HTMLElement, view: Window): number {
  const content = element.closest<HTMLElement>('[data-game-board-content]');
  if (!content) return 0;
  let total = 0;
  let current: HTMLElement = element;
  for (let depth = 0; depth < MAX_DOM_WALK && current !== content; depth++) {
    const parent = layoutParentOf(current, content, view);
    if (parent === null) break;
    const style = view.getComputedStyle(parent);
    total +=
      verticalSiblingsHeight(parent, current, style, view) +
      verticalChrome(style);
    current = parent;
  }
  return total;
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
    let lastSelfWidth: number | undefined;
    const read = (): number | undefined => {
      const rem =
        Number.parseFloat(
          getComputedStyle(element.ownerDocument.documentElement).fontSize
        ) || 16;
      const held = heldRoom(element);
      const width = element.getBoundingClientRect().width;
      setWide(width >= WIDE_REM * rem);
      setRoom(held);
      return held;
    };
    const view = element.ownerDocument.defaultView;
    if (!view) {
      read();
      return undefined;
    }
    const cancelSettle = settleBeforePaint(view, read, { passes: 1 });
    const observer = createFrameResizeObserver(view, (entries) => {
      const selfEntry = entries.find((entry) => entry.target === element);
      const nextSelfWidth = selfEntry?.contentRect.width;
      if (
        entries.length === 1 &&
        selfEntry !== undefined &&
        lastSelfWidth !== undefined &&
        nextSelfWidth === lastSelfWidth
      )
        return;
      if (nextSelfWidth !== undefined) lastSelfWidth = nextSelfWidth;
      read();
    });
    const targets = new Set(
      [
        element,
        element.parentElement,
        element.closest('[data-game-board]'),
        element.closest('[data-game-board-content]'),
      ].filter((target): target is Element => target !== null)
    );
    for (const target of targets) observer?.observe(target);
    return () => {
      cancelSettle();
      observer?.disconnect();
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
