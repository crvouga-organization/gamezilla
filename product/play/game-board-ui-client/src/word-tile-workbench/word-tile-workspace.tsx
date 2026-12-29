import {
  afterPaint,
  useOptionalFramePort,
  useOptionalTimers,
} from '@platform/clock-client/solid';
import { whenInPage } from '@platform/ui-client/element-handle';
import {
  createFrameResizeObserver,
  settleBeforePaint,
} from '@platform/ui-client/observe-element-resize';
import { createScreenSlot } from '@platform/ui-client/screen-slot';
import { dataAttrs } from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  children,
  createSignal,
  onCleanup,
  onSettled,
  Show,
} from 'solid-js';
import controls from './word-tile-controls.module.css';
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

type WorkspaceSnapshot = {
  selfWidth: number | undefined;
  readonly heights: Map<Element, number>;
};

function workspaceResizeChanged(
  entries: readonly ResizeObserverEntry[],
  element: HTMLElement,
  snapshot: WorkspaceSnapshot
): boolean {
  if (entries.length === 0) return true;
  return entries.some((entry) => {
    if (entry.target === element) {
      return (
        snapshot.selfWidth === undefined ||
        entry.contentRect.width !== snapshot.selfWidth
      );
    }
    const knownHeight = snapshot.heights.get(entry.target);
    return (
      knownHeight === undefined || entry.contentRect.height !== knownHeight
    );
  });
}

function observeWorkspaceLayout(
  element: HTMLElement,
  view: Window & typeof globalThis,
  onMeasure: (wide: boolean, room: number | undefined) => void
): () => void {
  const region = element.closest<HTMLElement>('[data-game-board]');
  const content = element.closest<HTMLElement>('[data-game-board-content]');
  const parent = element.parentElement;
  const snapshot: WorkspaceSnapshot = {
    selfWidth: undefined,
    heights: new Map(),
  };
  const read = (): number | undefined => {
    const rem =
      Number.parseFloat(
        view.getComputedStyle(view.document.documentElement).fontSize
      ) || 16;
    const held = heldRoom(element);
    const width = element.getBoundingClientRect().width;
    snapshot.selfWidth = width;
    if (region !== null) snapshot.heights.set(region, region.clientHeight);
    if (content !== null) snapshot.heights.set(content, content.clientHeight);
    if (parent !== null) snapshot.heights.set(parent, parent.clientHeight);
    onMeasure(width >= WIDE_REM * rem, held);
    return held;
  };
  const cancelSettle = settleBeforePaint(view, read, { passes: 1 });
  const observer = createFrameResizeObserver(view, (entries) => {
    if (!workspaceResizeChanged(entries, element, snapshot)) return;
    const selfEntry = entries.find((entry) => entry.target === element);
    if (selfEntry !== undefined)
      snapshot.selfWidth = selfEntry.contentRect.width;
    read();
  });
  const targets = new Set(
    [element, parent, region, content].filter(
      (target): target is HTMLElement => target !== null
    )
  );
  for (const target of targets) observer?.observe(target);
  return () => {
    cancelSettle();
    observer?.disconnect();
  };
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
    return whenInPage(element, (view) =>
      observeWorkspaceLayout(element, view, (nextWide, nextRoom) => {
        setWide(nextWide);
        setRoom(nextRoom);
      })
    );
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

function useBoardStageReady(
  root: () => HTMLElement | undefined
): Accessor<boolean> {
  const frame = useOptionalFramePort();
  const timers = useOptionalTimers();
  if (!frame?.synchronizedWithPaint || timers === undefined) return () => true;
  const [ready, setReady] = createSignal(false);
  let stop = (): void => undefined;
  onCleanup(() => stop());
  onSettled(() => {
    const element = root();
    if (!element?.closest('[data-game-fixed]')) {
      setReady(true);
      return;
    }
    stop();
    stop = afterPaint(frame, timers, () => setReady(true));
  });
  return ready;
}

type WorkspaceProps = {
  task?: 'match' | 'puzzle' | undefined;
  notice?: JSX.Element;
  rack: JSX.Element;
  actions?: JSX.Element;
  feedback?: JSX.Element;
  board: JSX.Element;
  /** A finished game: the board is for review, so it takes less room. */
  finished?: boolean;
};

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
export function WordTileWorkspace(props: WorkspaceProps): JSX.Element {
  let root: HTMLDivElement | undefined;
  const { wide, room } = createWorkspaceMeasure(() => root);
  const boardReady = useBoardStageReady(() => root);
  const noticeSlot = createScreenSlot(() => props.notice);
  const notice = children(() => (
    <div class={styles['notice']}>{noticeSlot.content()}</div>
  ));
  const rackSlot = createScreenSlot(() => props.rack);
  const rack = children(() => (
    <div class={styles['rack']}>{rackSlot.content()}</div>
  ));
  const actions = children(() => (
    <div class={`${styles['actions']} ${controls['commands']}`}>
      {props.actions}
    </div>
  ));
  const feedback = children(() => (
    <div class={styles['feedback']}>{props.feedback}</div>
  ));
  const board = children(() => (
    <div class={styles['board']}>
      <Show when={boardReady()}>{props.board}</Show>
    </div>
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
