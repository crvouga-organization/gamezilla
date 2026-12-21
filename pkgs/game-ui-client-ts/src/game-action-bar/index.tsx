import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Button } from '@pkgs/ui-root-client-ts/button';
import type { IconComponent } from '@pkgs/ui-root-client-ts/create-icon';
import {
  ArrowLeftRightIcon,
  ArrowUpDownIcon,
  CheckIcon,
  ChevronsRightIcon,
  CompassIcon,
  EllipsisIcon,
  PlayIcon,
  RedoIcon,
  ShuffleIcon,
  UndoIcon,
  XIcon,
} from '@pkgs/ui-root-client-ts/icons';
import { createFrameResizeObserver } from '@pkgs/ui-root-client-ts/observe-element-resize';
import { createScreenSlot } from '@pkgs/ui-root-client-ts/screen-slot';
import type { ComponentDataSet } from '@pkgs/ui-root-shared-ts/component-id';
import { dataAttrs } from '@pkgs/ui-root-shared-ts/component-id';
import type { JSX } from '@solidjs/web';
import { createEffect, createMemo, createSignal, For, Show } from 'solid-js';
import styles from '../game-session-layout/command-bar.module.css';

export type GameActionIconName =
  | 'check'
  | 'cancel'
  | 'undo'
  | 'redo'
  | 'shuffle'
  | 'skip'
  | 'exchange'
  | 'move'
  | 'wall-h'
  | 'wall-v'
  | 'play';

const GAME_ACTION_ICONS: Readonly<Record<GameActionIconName, IconComponent>> = {
  check: CheckIcon,
  cancel: XIcon,
  undo: UndoIcon,
  redo: RedoIcon,
  shuffle: ShuffleIcon,
  skip: ChevronsRightIcon,
  exchange: ArrowLeftRightIcon,
  move: CompassIcon,
  'wall-h': ArrowLeftRightIcon,
  'wall-v': ArrowUpDownIcon,
  play: PlayIcon,
};

const ACTION_ICON_LOOKUP: Readonly<Record<string, IconComponent>> =
  GAME_ACTION_ICONS;

function resolveActionIcon(item: GameActionItem): IconComponent | undefined {
  if (typeof item.icon === 'string') return ACTION_ICON_LOOKUP[item.icon];
  if (item.icon !== undefined) return item.icon;
  return ACTION_ICON_LOOKUP[item.id];
}

export type GameActionItem = {
  id: string;
  label: JSX.Element;
  icon?: IconComponent | GameActionIconName | undefined;
  testId: string;
  onPress: () => void;
  disabled?: boolean | undefined;
  emphasis?: 'primary' | undefined;
  pressed?: boolean | undefined;
};

export type GameActionBarProps = {
  items: readonly GameActionItem[];
  /** The frame's own commands, after the game's actions. */
  children?: JSX.Element | undefined;
  /** Names the group of actions. */
  'aria-label'?: string | undefined;
  /**
   * `full` (default): a row of its own. `content`: only as wide as its
   * buttons, so it can share a wrapping row with another command (the
   * record's "History and stats").
   */
  width?: 'full' | 'content' | undefined;
  /** DOM `data-*` identifiers (`data-component`, `data-src`, …). */
  dataSet?: ComponentDataSet | undefined;
};

function ActionButton(props: {
  item: GameActionItem | undefined;
}): JSX.Element {
  const primary = (): boolean =>
    props.item?.emphasis === 'primary' || props.item?.pressed === true;
  return (
    <Show when={props.item}>
      {(item) => (
        <Button
          title={item().label}
          icon={resolveActionIcon(item())}
          intent={primary() ? 'primary' : 'neutral'}
          variant={primary() ? 'solid' : 'outline'}
          disabled={item().disabled}
          aria-pressed={item().pressed}
          onClick={() => item().onPress()}
          dataSet={{ testid: item().testId, action: item().id }}
          companionTarget={item().id}
        />
      )}
    </Show>
  );
}

function destructive(node: unknown): boolean {
  return (
    node instanceof Element &&
    (node.matches('[data-intent="danger"]') ||
      node.querySelector('[data-intent="danger"]') !== null)
  );
}

function destructiveLast<T>(nodes: readonly T[]): T[] {
  return [
    ...nodes.filter((node) => !destructive(node)),
    ...nodes.filter(destructive),
  ];
}

/**
 * `GameActionBar` -- what a person can do in the game right now, as one
 * wrapping row of buttons: the game's own actions (`items`) and then the
 * frame's commands (`children`: resign, offer a draw). A destructive command
 * (`intent="danger"`: resign, cancel the game) always comes last, after every
 * helper, whatever order the caller wrote. Secondary (outlined)
 * by default; `emphasis: 'primary'` for the one next step; `pressed` makes an
 * item a tool toggle (`aria-pressed`), so the chosen tool is announced, not
 * only colored. No margins of its own, so it sits in a sticky footer as well
 * as under the board; with nothing to show it draws nothing.
 *
 * @example
 * ```tsx
 * <GameActionBar
 *   aria-label="Actions"
 *   items={[
 *     { id: 'move', label: 'Move', testId: 'game-mode-move', onPress: move, pressed: true },
 *     { id: 'pass', label: 'Pass', testId: 'game-pass', onPress: pass, emphasis: 'primary' },
 *   ]}
 * >
 *   <Button title="Resign" intent="neutral" variant="outline" onClick={resign} />
 * </GameActionBar>
 * ```
 */
export function GameActionBar(props: GameActionBarProps): JSX.Element {
  const commands = createScreenSlot(() => props.children);
  const ordered = createMemo(() => destructiveLast(commands.content.toArray()));
  const items = createMemo(
    () => new Map(props.items.map((item) => [item.id, item]))
  );
  const ids = createMemo(() => [...items().keys()]);
  return (
    <Show when={props.items.length > 0 || commands.present()}>
      <div
        class={[
          'flex flex-row flex-wrap items-center gap-2 min-w-0 max-w-full shrink *:max-w-full',
          { 'w-full': props.width !== 'content' },
        ]}
        role="group"
        aria-label={props['aria-label']}
        {...dataAttrs({ component: 'GameActionBar', ...props.dataSet })}
      >
        <For each={ids()}>
          {(id) => <ActionButton item={items().get(id)} />}
        </For>
        <Show when={commands.present()}>{ordered()}</Show>
      </div>
    </Show>
  );
}

export function fitCommands<Id>(
  ids: readonly Id[],
  slots: number,
  rankOf: (id: Id) => number
): { direct: Id[]; more: Id[] } {
  if (ids.length <= slots) return { direct: [...ids], more: [] };
  return fitWithMore(ids, slots - 1, rankOf, () => 1);
}

function fitWithMore<Id>(
  ids: readonly Id[],
  available: number,
  rankOf: (id: Id) => number,
  costOf: (id: Id) => number
) {
  const kept = new Set<Id>();
  let room = available;
  for (const rank of [...new Set(ids.map(rankOf))].sort((a, b) => a - b)) {
    const tier = ids.filter((id) => rankOf(id) === rank);
    const cost = tier.reduce((sum, id) => sum + costOf(id), 0);
    if (cost > room) break;
    for (const id of tier) kept.add(id);
    room -= cost;
  }
  return {
    direct: ids.filter((id) => kept.has(id)),
    more: ids.filter((id) => !kept.has(id)),
  };
}

const MORE_COMMANDS = 'game-command-more';
const COMMAND_MIN_WIDTH = 60;
const COMPACT_ROW_MAX_HEIGHT = 560;
const RANK = { menu: 0, step: 10, command: 100, destructive: 1000 } as const;

type RowCache = {
  readonly commands: readonly HTMLElement[];
  readonly widths: ReadonlyMap<HTMLElement, number>;
  readonly ranks: ReadonlyMap<HTMLElement, number>;
  readonly compactHeight: boolean;
  readonly gap: number;
};

function commandRank(command: HTMLElement, at: number): number {
  const given = Number(command.dataset['barRank'] ?? Number.NaN);
  if (!Number.isNaN(given)) return given;
  if (destructive(command)) return RANK.destructive + at;
  if (command.matches('[aria-haspopup]')) return RANK.menu;
  return command.matches('[data-variant="solid"][data-intent="primary"]')
    ? RANK.step + at
    : RANK.command + at;
}

function clearRowOverflow(row: HTMLElement): void {
  for (const cmd of row.querySelectorAll<HTMLElement>('[data-bar-overflow]'))
    cmd.removeAttribute('data-bar-overflow');
}

function measureRowCache(
  row: HTMLElement,
  compactHeight: boolean,
  gap: number
): RowCache | null {
  const commands = [...row.querySelectorAll<HTMLElement>('.btn')].filter(
    (cmd) => cmd.dataset['testid'] !== MORE_COMMANDS
  );
  if (commands.length < 2) return null;
  clearRowOverflow(row);
  row.dataset['measuring'] = 'true';
  const widths = new Map(commands.map((each) => [each, each.offsetWidth]));
  row.removeAttribute('data-measuring');
  const ranks = new Map(
    commands.map((each, at) => [each, commandRank(each, at)])
  );
  return { commands, widths, ranks, compactHeight, gap };
}

function applyRowOverflow(cache: RowCache, width: number): boolean {
  const cost = (cmd: HTMLElement) => (cache.widths.get(cmd) ?? 0) + cache.gap;
  const total = cache.commands.reduce(
    (sum, cmd) => sum + cost(cmd),
    -cache.gap
  );
  const over =
    total <= width
      ? []
      : fitWithMore(
          cache.commands,
          width - COMMAND_MIN_WIDTH,
          (each) => cache.ranks.get(each) ?? 0,
          cost
        ).more;
  const hidden = new Set(over);
  for (const cmd of cache.commands) {
    const hide = hidden.has(cmd);
    if (hide && cmd.dataset['barOverflow'] !== 'true')
      cmd.dataset['barOverflow'] = 'true';
    else if (!hide && cmd.dataset['barOverflow'] === 'true')
      cmd.removeAttribute('data-bar-overflow');
  }
  return over.length > 0;
}

function resolveRowCache(
  element: HTMLElement,
  cache: RowCache | null | undefined,
  compact: boolean,
  gap: number
): RowCache | null {
  if (cache === undefined) return measureRowCache(element, compact, gap);
  if (cache === null) return null;
  if (cache.compactHeight === compact && cache.gap === gap) return cache;
  return measureRowCache(element, compact, gap);
}

function rowWraps(element: HTMLElement, style: CSSStyleDeclaration): boolean {
  return (
    element.clientWidth === 0 ||
    (style.flexWrap !== 'nowrap' && style.flexWrap !== 'wrap-reverse')
  );
}

function bindRowOverflow(
  element: HTMLElement,
  setMore: (value: boolean) => void,
  setOpen: (value: boolean) => void
): () => void {
  const view = element.ownerDocument.defaultView;
  let cache: RowCache | null | undefined;
  const reset = (): void => {
    clearRowOverflow(element);
    setMore(false);
    setOpen(false);
  };
  const fit = (invalidate: boolean): void => {
    if (invalidate) cache = undefined;
    const style = view
      ? view.getComputedStyle(element)
      : getComputedStyle(element);
    if (rowWraps(element, style)) {
      reset();
      return;
    }
    const gap = Number.parseFloat(style.columnGap) || 0;
    const compact = (view?.innerHeight ?? 0) <= COMPACT_ROW_MAX_HEIGHT;
    const resolved = resolveRowCache(element, cache, compact, gap);
    cache = resolved;
    if (resolved === null) {
      reset();
      return;
    }
    const hasMore = applyRowOverflow(resolved, element.clientWidth);
    setMore(hasMore);
    if (!hasMore) setOpen(false);
  };
  fit(true);
  const resized =
    view !== null
      ? createFrameResizeObserver(view, () => fit(false))
      : new ResizeObserver(() => fit(false));
  const changed = new MutationObserver(() => fit(true));
  resized?.observe(element);
  changed.observe(element, {
    childList: true,
    subtree: true,
    characterData: true,
  });
  return () => {
    resized?.disconnect();
    changed.disconnect();
  };
}

function MoreCommands(props: {
  open: boolean;
  toggle: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Button
      title={t`More`}
      icon={EllipsisIcon}
      variant="outline"
      intent="neutral"
      aria-expanded={props.open}
      onClick={() => props.toggle()}
      dataSet={{ testid: MORE_COMMANDS, 'more-commands': '' }}
    />
  );
}

function createDismissal(
  opened: () => HTMLElement | undefined,
  close: () => void
): void {
  createEffect(opened, (element) => {
    if (element === undefined) return;
    const doc = element.ownerDocument;
    const trigger = element.querySelector<HTMLElement>('[data-more-commands]');
    if (trigger === doc.activeElement)
      element
        .querySelector<HTMLElement>(
          '[data-bar-overflow="true"]:not(:disabled, [aria-disabled="true"])'
        )
        ?.focus({ preventScroll: true });
    const leave = (event: Event): void => {
      const target = event.target instanceof Element ? event.target : null;
      const command = target?.closest<HTMLElement>('.btn');
      if (
        event.type === 'click'
          ? command?.dataset['testid'] !== MORE_COMMANDS
          : !element.contains(target)
      )
        close();
    };
    const escape = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      event.stopPropagation();
      close();
      trigger?.focus({ preventScroll: true });
    };
    element.addEventListener('click', leave);
    element.addEventListener('keydown', escape);
    doc.addEventListener('pointerdown', leave);
    return () => {
      element.removeEventListener('click', leave);
      element.removeEventListener('keydown', escape);
      doc.removeEventListener('pointerdown', leave);
    };
  });
}

function createRowOverflow() {
  const [row, setRow] = createSignal<HTMLElement>();
  const [more, setMore] = createSignal(false);
  const [open, setOpen] = createSignal(false);
  createEffect(row, (element) => {
    if (element === undefined || typeof ResizeObserver === 'undefined') return;
    return bindRowOverflow(element, setMore, setOpen);
  });
  createDismissal(
    () => (open() ? row() : undefined),
    () => setOpen(false)
  );
  const toggle = (): void => {
    const element = row();
    if (element !== undefined && !open())
      element.style.setProperty('--row-height', `${element.offsetHeight}px`);
    setOpen((now) => !now);
  };
  return { setRow, more, open, toggle };
}

export type GameCommandBarProps = {
  /** High-intent next action stacked above the command row. */
  readonly primary?: JSX.Element | undefined;
  /** Single horizontal row of secondary game actions with icons. */
  readonly children?: JSX.Element | undefined;
  /** Optional compact status or supplementary notes below the command row. */
  readonly footer?: JSX.Element | undefined;
  /** Render inside a bottom/side command bar or inside an end-game dialog. */
  readonly layout?: 'bar' | 'dialog' | undefined;
  readonly 'aria-label'?: string | undefined;
  readonly dataSet?: ComponentDataSet | undefined;
};

/**
 * `GameCommandBar` -- consistent action bar shared across game sessions,
 * matchmaking, puzzle packs, and chess puzzles: an optional promoted primary
 * CTA above a single horizontal row of icon-equipped actions. On a phone the
 * row stays one line and never scrolls sideways: commands that do not fit go
 * behind a "More" button that lifts them over the row, last written first and
 * destructive ones before any other. `data-bar-rank` on a command says how
 * long it keeps its place (0 always stays); equal ranks leave together.
 */
export function GameCommandBar(props: GameCommandBarProps): JSX.Element {
  const primary = createScreenSlot(() => props.primary);
  const row = createScreenSlot(() => props.children);
  const footer = createScreenSlot(() => props.footer);
  const overflow = createRowOverflow();
  return (
    <Show when={primary.present() || row.present() || footer.present()}>
      <div
        class={styles['commandBar']}
        data-layout={props.layout ?? 'bar'}
        data-has-primary={primary.present() ? 'true' : undefined}
        role={props['aria-label'] !== undefined ? 'group' : undefined}
        aria-label={props['aria-label']}
        {...dataAttrs({ component: 'GameCommandBar', ...props.dataSet })}
      >
        <Show when={primary.present()}>
          <div class={styles['primary']} data-command-part="primary">
            {primary.content()}
          </div>
        </Show>
        <Show when={row.present()}>
          <div
            ref={overflow.setRow}
            class={styles['row']}
            data-command-part="row"
            data-expanded={overflow.open() ? 'true' : undefined}
          >
            {row.content()}
            <Show when={overflow.more()}>
              <MoreCommands open={overflow.open()} toggle={overflow.toggle} />
            </Show>
          </div>
        </Show>
        <Show when={footer.present()}>
          <div class={styles['footer']} data-command-part="footer">
            {footer.content()}
          </div>
        </Show>
      </div>
    </Show>
  );
}

import { useLayoutMode } from '@pkgs/ui-root-client-ts/use-layout-mode';
import { type Accessor, createContext, useContext } from 'solid-js';

export const CommandSpace = createContext<Accessor<number>>(() => 0);
export function actionSlots(width: number) {
  return Math.max(0, Math.floor((width - 12) / 72));
}
export function useCommandSpace() {
  const width = useContext(CommandSpace);
  const mode = useLayoutMode();
  return {
    separated: () => (width() > 0 ? width() >= 880 : mode() === 'wide'),
    capacity: () => actionSlots(width()),
  };
}

export type SessionFacts = {
  canFlip: boolean;
  observing: boolean;
  accompanied: boolean;
  record: 'none' | 'empty' | 'played';
  history: boolean;
  otherGame: boolean;
  stopped: boolean;
  play: {
    sessionActions: readonly unknown[];
    canResign: boolean;
    canTakeBack?: boolean;
    canOfferDraw: boolean;
    canAnswerDraw: boolean;
    canClaimWin: boolean;
    heldResign: boolean;
    heldOfferDraw: boolean;
    offerAgainLater: boolean;
    canCancel: boolean;
  };
};

function reserved(facts: SessionFacts) {
  const play = facts.play;
  return (
    play.sessionActions.length +
    Number(facts.canFlip) +
    Number(facts.observing) +
    Number(facts.accompanied) +
    Number(play.heldResign) +
    Number(play.heldOfferDraw) +
    Number(play.canClaimWin) +
    (play.canAnswerDraw ? 2 : 0) +
    Number(play.canOfferDraw) +
    Number(play.canResign && !play.canAnswerDraw)
  );
}
function cancelOffered(play: SessionFacts['play']) {
  return play.canCancel && !play.canResign && !play.heldResign;
}
export function sessionPlan(facts: SessionFacts, capacity: number) {
  const play = facts.play;
  const choices = [
    ...(facts.record !== 'none' ? ['moves'] : []),
    ...(facts.history ? ['history'] : []),
    ...(play.canAnswerDraw && play.canResign ? ['resign'] : []),
    ...(cancelOffered(play) ? ['cancel'] : []),
  ];
  const room = capacity - reserved(facts);
  const menu =
    play.canTakeBack === true ||
    facts.otherGame ||
    play.offerAgainLater ||
    facts.stopped ||
    room < choices.length;
  return { menu, direct: choices.slice(0, Math.max(0, room - Number(menu))) };
}

export type MatchFacts = {
  draw: 'none' | 'offer' | 'offered' | 'answer';
  leave: 'abort' | 'resign' | null;
  canFlip: boolean;
  recorded: boolean;
  choosing: boolean;
};
export function matchPlan(game: MatchFacts, capacity: number) {
  const slots = game.choosing ? 0 : capacity;
  const answering = game.draw === 'answer';
  const used = answering
    ? 2
    : Number(game.draw !== 'none') + Number(!!game.leave);
  const tools = [
    ...(game.canFlip ? ['flip'] : []),
    ...(game.recorded ? ['moves'] : []),
  ];
  const menu = slots < used + tools.length + Number(answering && !!game.leave);
  return {
    menu,
    direct: tools.slice(0, Math.max(0, slots - used - Number(menu))),
    leave: answering && menu ? null : game.leave,
  };
}
