import { createSteadyEffect } from '@platform/clock-client/steady';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { BottomActionRow } from '@platform/ui-client/bottom-action-bar';
import { Button } from '@platform/ui-client/button';
import type { IconComponent } from '@platform/ui-client/create-icon';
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
} from '@platform/ui-client/icons';
import { createScreenSlot } from '@platform/ui-client/screen-slot';
import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import { dataAttrs } from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import {
  createMemo,
  createSignal,
  For,
  onSettled,
  Show,
  untrack,
} from 'solid-js';
import boardStyles from '../game-board-stage/game-board-stage.module.css';
import { usePlayClock } from '../game-clock/index';
import {
  destructiveCommand,
  fitWithMore,
  MORE_COMMANDS,
  observeRowOverflow,
} from '../game-section/index';
import styles from '../game-session-layout/command-bar.module.css';

type GameActionIconName =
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

function destructiveLast<T>(nodes: readonly T[]): T[] {
  return [
    ...nodes.filter((node) => !destructiveCommand(node)),
    ...nodes.filter(destructiveCommand),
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
  createSteadyEffect(opened, (element) => {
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
      if (event.type === 'pointerdown') {
        if (!element.contains(target)) close();
        return;
      }
      const command = target?.closest<HTMLElement>('.btn');
      if (command?.dataset['testid'] === MORE_COMMANDS) return;
      const restore =
        command?.dataset['barOverflow'] === 'true' &&
        command === doc.activeElement;
      close();
      if (restore) trigger?.focus({ preventScroll: true });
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
  createSteadyEffect(row, (element) => {
    if (element === undefined || typeof ResizeObserver === 'undefined') return;
    return observeRowOverflow(element, (hasMore) => {
      setMore(hasMore);
      if (!hasMore) setOpen(false);
    });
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
          <BottomActionRow
            ref={overflow.setRow}
            presentation={props.layout}
            dataSet={{
              'command-part': 'row',
              expanded: String(overflow.open()),
            }}
          >
            {row.content()}
            <Show when={overflow.more()}>
              <MoreCommands open={overflow.open()} toggle={overflow.toggle} />
            </Show>
          </BottomActionRow>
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

import { useLayoutMode } from '@platform/ui-client/use-layout-mode';
import { type Accessor, createContext, useContext } from 'solid-js';

export const CommandSpace = createContext<Accessor<number>>(() => 0);
export const CommandStageHeight = createContext<Accessor<number>>(() => 0);
export function actionSlots(width: number) {
  return Math.max(0, Math.floor((width - 12) / 72));
}
export function useCommandSpace() {
  const width = useContext(CommandSpace);
  const height = useContext(CommandStageHeight);
  const mode = useLayoutMode();
  const flat = () => width() >= 550 && height() > 0 && height() < 440;
  return {
    flat,
    separated: () =>
      width() > 0 ? width() >= 880 && !flat() : mode() === 'wide',
    capacity: () => actionSlots(width()),
  };
}

export type SessionFacts = {
  responding: boolean;
  canFlip: boolean;
  observing: boolean;
  accompanied: boolean;
  botPlayer?: boolean;
  record: 'none' | 'empty' | 'played';
  history: boolean;
  otherGame: boolean;
  stopped: boolean;
  play: {
    sessionActions: readonly unknown[];
    canResign: boolean;
    canTakeBack?: boolean;
    canOfferDraw: boolean;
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
    Number(play.canOfferDraw) +
    Number(play.canResign)
  );
}
function cancelOffered(play: SessionFacts['play']) {
  return play.canCancel && !play.canResign && !play.heldResign;
}
function sessionChoices(facts: SessionFacts) {
  const play = facts.play;
  return [
    ...(facts.record !== 'none' ? ['moves'] : []),
    ...(facts.history ? ['history'] : []),
    ...(cancelOffered(play) ? ['cancel'] : []),
  ];
}
export function sessionPlan(facts: SessionFacts, capacity: number) {
  const play = facts.play;
  if (facts.responding || (facts.botPlayer && play.canResign))
    return { menu: true, direct: [] };
  const choices = sessionChoices(facts);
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
  claiming?: boolean;
};
export function matchPlan(game: MatchFacts, capacity: number) {
  if (game.draw === 'answer')
    return {
      menu: game.canFlip || game.recorded || game.leave !== null,
      direct: [],
      leave: null,
    };
  const slots = game.choosing ? 0 : capacity;
  const used =
    Number(game.draw !== 'none') +
    Number(!!game.leave) +
    Number(game.claiming === true);
  const tools = [
    ...(game.canFlip ? ['flip'] : []),
    ...(game.recorded ? ['moves'] : []),
  ];
  const menu = slots < used + tools.length;
  return {
    menu,
    direct: tools.slice(0, Math.max(0, slots - used - Number(menu))),
    leave: game.leave,
  };
}

/**
 * Keep the board visible while its player reviews a local move. The board
 * supplies the pending action and owns both sending and cancelling it.
 * Focus moves to Confirm while a choice is pending. Escape cancels.
 */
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
    <div class={boardStyles['moveDecision']} role="group" ref={row}>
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
