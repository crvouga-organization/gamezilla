import { OutlineHeading } from '@platform/ui-client/heading';
import {
  cancelFrameBatch,
  scheduleFrameBatch,
} from '@platform/ui-client/observe-element-resize';
import { createScreenSlot } from '@platform/ui-client/screen-slot';
import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import { dataAttrs } from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import { createUniqueId, Show } from 'solid-js';
import styles from '../game-ui.module.css';
import componentStyles from './game-section.module.css';

export type GameSectionProps = {
  title: JSX.Element;
  description?: JSX.Element;
  children: JSX.Element;
  footer?: JSX.Element;
  /**
   * A quiet control at the title's far end: a way out of the section
   * (`History and stats`), kept apart from the commands in its footer.
   */
  trailing?: JSX.Element;
  /**
   * Beside a wide board (`GameLayout`), the section stretches to the foot
   * of its column, so the board and the rail end on one line; a move table
   * in it takes the extra room and scrolls inside. Phones keep its own
   * height.
   */
  fill?: boolean | undefined;
  /**
   * A picture of what the section sets up (a game's board preview), as a
   * card of its own paired with the section: beside it and as tall as it
   * when wide, a compact card above it on a phone. Never inside the section
   * among its body, where it reads as one more item of the body.
   */
  media?: JSX.Element | undefined;
  dataSet?: ComponentDataSet | undefined;
};

type ScreenSlot = ReturnType<typeof createScreenSlot>;

function SectionMediaPair(props: {
  media: ScreenSlot;
  children: JSX.Element;
}): JSX.Element {
  return (
    <div class={componentStyles['sectionRoom']} data-section-media="true">
      <div
        class={componentStyles['sectionPair']}
        {...dataAttrs({ component: 'GameSectionPair' })}
      >
        <div class={`${componentStyles['sectionMedia']} cardPaint`}>
          {props.media.content()}
        </div>
        {props.children}
      </div>
    </div>
  );
}

export function GameSection(props: GameSectionProps): JSX.Element {
  const id = createUniqueId();
  const description = createScreenSlot(() => props.description);
  const footer = createScreenSlot(() => props.footer);
  const trailing = createScreenSlot(() => props.trailing);
  const media = createScreenSlot(() => props.media);
  const card = (): JSX.Element => (
    <section
      class={`${styles['section']} cardPaint`}
      aria-labelledby={id}
      data-fill={String(props.fill === true)}
      data-section-media={String(media.present())}
      {...dataAttrs({ component: 'GameSection', ...props.dataSet })}
    >
      <div class="box gap-1" data-section-part="head">
        <div class="box flex-row items-center justify-between gap-2 min-w-0">
          <OutlineHeading id={id} class="text textHeading min-w-0">
            {props.title}
          </OutlineHeading>
          <Show when={trailing.present()}>
            <div class="box flex-row items-center shrink-0">
              {trailing.content()}
            </div>
          </Show>
        </div>
        <Show when={description.present()}>
          <p class="text textBody text-text-secondary">
            {description.content()}
          </p>
        </Show>
      </div>
      {props.children}
      <Show when={footer.present()}>
        <div
          class={`${styles['sectionFooter']} ${componentStyles['sectionFoot']}`}
          data-section-part="foot"
        >
          {footer.content()}
        </div>
      </Show>
    </section>
  );
  return (
    <Show when={media.present()} fallback={card()}>
      <SectionMediaPair media={media}>{card()}</SectionMediaPair>
    </Show>
  );
}

/**
 * A row of game commands, wrapping when the line is short. `share`: the
 * commands split the row evenly, each at most a primary command's width
 * (320px), so one prominent command (Start) and its companion (I'm not
 * ready) read as a pair instead of a stretched bar and a stray link.
 * `fill`: the commands split the column's whole width, as a dock's do, so
 * a page's one command lines up with the rows above it.
 */
export function GameActions(props: {
  children: JSX.Element;
  sizing?: 'content' | 'share' | 'fill' | undefined;
  /** Keep one control row in place when commands disappear between turns. */
  reserve?: boolean | undefined;
}): JSX.Element {
  const content = createScreenSlot(() => props.children);
  return (
    <Show when={content.present() || props.reserve}>
      <div
        class={`${styles['actions']} ${componentStyles['commands']} ${props.sizing === 'fill' ? componentStyles['fill'] : ''}`}
        data-reserve={props.reserve ? '' : undefined}
        data-sizing={props.sizing ?? 'content'}
        {...dataAttrs({ component: 'GameActions' })}
      >
        {content.content()}
      </div>
    </Show>
  );
}

export const MORE_COMMANDS = 'game-command-more';
const COMMAND_MIN_WIDTH = 60;
const RANK = { menu: 0, step: 10, command: 100, destructive: 1000 } as const;
const MENU_COMMAND =
  '[aria-haspopup="menu"], [aria-haspopup][data-companion-target="more"]';

export function destructiveCommand(node: unknown): boolean {
  return (
    node instanceof Element &&
    (node.matches('[data-intent="danger"]') ||
      node.querySelector('[data-intent="danger"]') !== null)
  );
}

export function fitWithMore<Id>(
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

function commandRank(command: HTMLElement, at: number): number {
  const given = Number(command.dataset['barRank'] ?? Number.NaN);
  if (!Number.isNaN(given)) return given;
  if (destructiveCommand(command)) return RANK.destructive + at;
  if (command.matches(MENU_COMMAND)) return RANK.menu;
  return command.matches('[data-variant="solid"][data-intent="primary"]')
    ? RANK.step + at
    : RANK.command + at;
}

function measureNaturalWidths(
  row: HTMLElement,
  commands: readonly HTMLElement[]
): ReadonlyMap<HTMLElement, number> {
  row.dataset['measuring'] = 'true';
  const widths = new Map(commands.map((each) => [each, each.offsetWidth]));
  row.removeAttribute('data-measuring');
  return widths;
}

const PAINT_ONLY_ATTRIBUTES = new Set([
  'id',
  'disabled',
  'data-bar-overflow',
  'data-disabled',
  'data-face',
  'data-pressed',
  'style',
]);

function commandLook(command: HTMLElement): string {
  const look: string[] = [];
  for (const { name, value } of command.attributes) {
    if (PAINT_ONLY_ATTRIBUTES.has(name) || name.startsWith('aria-')) continue;
    look.push(`${name}=${value}`);
  }
  return `${look.sort().join('|')}>${command.innerHTML}`;
}

function commandList(row: HTMLElement): readonly HTMLElement[] {
  return [...row.querySelectorAll<HTMLElement>('.btn')].filter(
    (command) => command.dataset['testid'] !== MORE_COMMANDS
  );
}

type CommandWidthsCache = Map<string, Map<string, number>>;

const MAX_WIDTH_CACHE_KEYS = 8;
const MAX_CACHED_LOOKS = 64;

function loadedFonts(view: Window | null): number {
  if (view === null || !('fonts' in view.document)) return 0;
  let loaded = 0;
  for (const face of view.document.fonts)
    if (face.status === 'loaded') loaded += 1;
  return loaded;
}

function createFontWatch(
  view: Window | null,
  cache: CommandWidthsCache
): () => void {
  let mostLoaded = 0;
  return () => {
    const loaded = loadedFonts(view);
    if (loaded <= mostLoaded) return;
    mostLoaded = loaded;
    cache.clear();
  };
}

function widthCacheKey(
  style: CSSStyleDeclaration,
  view: Window | null
): string {
  const shortViewport =
    view !== null && view.innerHeight > 0 && view.innerHeight <= 560;
  const direction = style.getPropertyValue('--action-direction');
  return `${style.fontSize}|${style.columnGap}|${direction}|${shortViewport ? '1' : '0'}`;
}

function rememberWidths(
  cache: CommandWidthsCache,
  key: string,
  widths: ReadonlyMap<HTMLElement, number>
): void {
  if (!cache.has(key) && cache.size >= MAX_WIDTH_CACHE_KEYS) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  const known = cache.get(key) ?? new Map<string, number>();
  if (known.size + widths.size > MAX_CACHED_LOOKS) known.clear();
  for (const [command, width] of widths) known.set(commandLook(command), width);
  cache.set(key, known);
}

function rememberedWidths(
  cache: CommandWidthsCache,
  key: string,
  commands: readonly HTMLElement[]
): ReadonlyMap<HTMLElement, number> | undefined {
  const known = cache.get(key);
  if (known === undefined) return undefined;
  const widths = new Map<HTMLElement, number>();
  for (const command of commands) {
    const width = known.get(commandLook(command));
    if (width === undefined) return undefined;
    widths.set(command, width);
  }
  return widths;
}

function computeOverflow(
  commands: readonly HTMLElement[],
  width: number,
  gap: number,
  widths: ReadonlyMap<HTMLElement, number>
): readonly HTMLElement[] {
  const cost = (command: HTMLElement) => (widths.get(command) ?? 0) + gap;
  if (commands.reduce((sum, command) => sum + cost(command), -gap) <= width)
    return [];
  const ranks = new Map(
    commands.map((each, at) => [each, commandRank(each, at)])
  );
  return fitWithMore(
    commands,
    width - COMMAND_MIN_WIDTH,
    (each) => ranks.get(each) ?? 0,
    cost
  ).more;
}

type RowMetrics = {
  readonly width: number;
  readonly gap: number;
  readonly key: string;
};

function readRowMetrics(
  row: HTMLElement,
  commands: readonly HTMLElement[],
  view: Window | null
): RowMetrics | undefined {
  if (commands.length < 2) return undefined;
  const style = getComputedStyle(row);
  const width = row.clientWidth;
  if (
    width === 0 ||
    (style.flexWrap !== 'nowrap' && style.flexWrap !== 'wrap-reverse')
  )
    return undefined;
  return {
    width,
    gap: Number.parseFloat(style.columnGap) || 0,
    key: widthCacheKey(style, view),
  };
}

type RowOverflowPlan =
  | {
      readonly kind: 'apply';
      readonly commands: readonly HTMLElement[];
      readonly more: readonly HTMLElement[];
      readonly widths?: ReadonlyMap<HTMLElement, number>;
    }
  | {
      readonly kind: 'measure';
      readonly commands: readonly HTMLElement[];
      readonly metrics: RowMetrics;
    };

function planRowOverflow(
  row: HTMLElement,
  cache: CommandWidthsCache,
  view: Window | null
): RowOverflowPlan {
  const commands = commandList(row);
  const metrics = readRowMetrics(row, commands, view);
  if (metrics === undefined) return { kind: 'apply', commands, more: [] };
  const widths = rememberedWidths(cache, metrics.key, commands);
  if (widths !== undefined) {
    const more = computeOverflow(commands, metrics.width, metrics.gap, widths);
    return { kind: 'apply', commands, more, widths };
  }
  return { kind: 'measure', commands, metrics };
}

function keepWordsWhole(widths: ReadonlyMap<HTMLElement, number>): void {
  for (const [command, width] of widths)
    command.style.setProperty('--command-words', `${width}px`);
}

function commitRowOverflow(
  row: HTMLElement,
  plan: RowOverflowPlan,
  cache: CommandWidthsCache,
  onMore: (hasMore: boolean) => void
): void {
  if (plan.kind === 'measure') {
    const widths = measureNaturalWidths(row, plan.commands);
    rememberWidths(cache, plan.metrics.key, widths);
    const more = computeOverflow(
      plan.commands,
      plan.metrics.width,
      plan.metrics.gap,
      widths
    );
    applyOverflowMarks(plan.commands, more);
    keepWordsWhole(widths);
    onMore(more.length > 0);
    return;
  }
  applyOverflowMarks(plan.commands, plan.more);
  if (plan.widths) keepWordsWhole(plan.widths);
  onMore(plan.more.length > 0);
}

function applyOverflowMarks(
  commands: readonly HTMLElement[],
  over: readonly HTMLElement[]
): void {
  const hidden = new Set(over);
  for (const command of commands) {
    const shouldHide = hidden.has(command);
    const isHidden = command.dataset['barOverflow'] === 'true';
    if (shouldHide && !isHidden) command.dataset['barOverflow'] = 'true';
    else if (!shouldHide && isHidden)
      command.removeAttribute('data-bar-overflow');
  }
}

function isMoreCommandNode(node: Node): boolean {
  if (node.nodeType === 8) return true;
  if (
    node instanceof HTMLElement &&
    (node.dataset['testid'] === MORE_COMMANDS ||
      node.hasAttribute('data-more-commands'))
  )
    return true;
  const parent = node instanceof Element ? node : node.parentElement;
  return parent?.closest(`[data-testid="${MORE_COMMANDS}"]`) !== null;
}

function onlyMoreButtonMutations(records: readonly MutationRecord[]): boolean {
  for (const record of records) {
    if (isMoreCommandNode(record.target)) continue;
    if (record.type !== 'childList') return false;
    for (const node of record.addedNodes) {
      if (!isMoreCommandNode(node)) return false;
    }
    for (const node of record.removedNodes) {
      if (!isMoreCommandNode(node)) return false;
    }
  }
  return true;
}

export function observeRowOverflow(
  element: HTMLElement,
  onMore: (hasMore: boolean) => void
): () => void {
  const view = element.ownerDocument.defaultView;
  const widthCache: CommandWidthsCache = new Map();
  const forgetOnNewFonts = createFontWatch(view, widthCache);
  let pendingWrite: RowOverflowPlan | undefined;
  const runWrite = (): void => {
    const work = pendingWrite;
    pendingWrite = undefined;
    if (work === undefined || !element.isConnected) return;
    commitRowOverflow(element, work, widthCache, onMore);
  };
  const runRead = (): void => {
    if (!element.isConnected || view === null) return;
    forgetOnNewFonts();
    pendingWrite = planRowOverflow(element, widthCache, view);
    scheduleFrameBatch(view, runWrite, 'write');
  };
  const scheduleFit = (): void => {
    if (view === null || typeof view.requestAnimationFrame !== 'function') {
      if (!element.isConnected) return;
      commitRowOverflow(
        element,
        planRowOverflow(element, widthCache, view),
        widthCache,
        onMore
      );
      return;
    }
    scheduleFrameBatch(view, runRead, 'read');
  };
  const resized =
    typeof ResizeObserver === 'undefined'
      ? undefined
      : new ResizeObserver(scheduleFit);
  const changed = new MutationObserver((records) => {
    if (!onlyMoreButtonMutations(records)) scheduleFit();
  });
  resized?.observe(element);
  changed.observe(element, {
    childList: true,
    subtree: true,
    characterData: true,
  });
  scheduleFit();
  return () => {
    pendingWrite = undefined;
    if (view !== null) {
      cancelFrameBatch(view, runRead);
      cancelFrameBatch(view, runWrite);
    }
    resized?.disconnect();
    changed.disconnect();
  };
}
