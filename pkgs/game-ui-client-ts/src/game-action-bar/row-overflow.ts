import { createFrameResizeObserver } from '@pkgs/ui-root-client-ts/observe-element-resize';

export const MORE_COMMANDS = 'game-command-more';
const COMMAND_MIN_WIDTH = 60;
const COMPACT_ROW_MAX_HEIGHT = 560;
const RANK = { menu: 0, step: 10, command: 100, destructive: 1000 } as const;

export function isDestructiveCommand(node: unknown): boolean {
  return (
    node instanceof Element &&
    (node.matches('[data-intent="danger"]') ||
      node.querySelector('[data-intent="danger"]') !== null)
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

function commandRank(command: HTMLElement, at: number): number {
  const given = Number(command.dataset['barRank'] ?? Number.NaN);
  if (!Number.isNaN(given)) return given;
  if (isDestructiveCommand(command)) return RANK.destructive + at;
  if (command.matches('[aria-haspopup]')) return RANK.menu;
  return command.matches('[data-variant="solid"][data-intent="primary"]')
    ? RANK.step + at
    : RANK.command + at;
}

function naturalWidths(row: HTMLElement, commands: readonly HTMLElement[]) {
  row.dataset['measuring'] = 'true';
  const widths = new Map(commands.map((each) => [each, each.offsetWidth]));
  row.removeAttribute('data-measuring');
  return widths;
}

type RowMeasureCache = {
  readonly commands: readonly HTMLElement[];
  readonly widths: ReadonlyMap<HTMLElement, number>;
  readonly ranks: ReadonlyMap<HTMLElement, number>;
  readonly compactHeight: boolean;
  readonly gap: number;
};

function rowCommands(row: HTMLElement): readonly HTMLElement[] {
  return [...row.querySelectorAll<HTMLElement>('.btn')].filter(
    (command) => command.dataset['testid'] !== MORE_COMMANDS
  );
}

function clearRowOverflow(row: HTMLElement): void {
  for (const command of row.querySelectorAll<HTMLElement>(
    '[data-bar-overflow]'
  ))
    command.removeAttribute('data-bar-overflow');
}

function applyRowOverflow(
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

function measureRowCache(
  row: HTMLElement,
  compactHeight: boolean,
  gap: number
): RowMeasureCache | null {
  const commands = rowCommands(row);
  if (commands.length < 2) return null;
  clearRowOverflow(row);
  const widths = naturalWidths(row, commands);
  const ranks = new Map(
    commands.map((each, at) => [each, commandRank(each, at)])
  );
  return { commands, widths, ranks, compactHeight, gap };
}

function overflowFromCache(
  cache: RowMeasureCache,
  width: number
): readonly HTMLElement[] {
  const cost = (command: HTMLElement) =>
    (cache.widths.get(command) ?? 0) + cache.gap;
  if (
    cache.commands.reduce((sum, command) => sum + cost(command), -cache.gap) <=
    width
  )
    return [];
  return fitWithMore(
    cache.commands,
    width - COMMAND_MIN_WIDTH,
    (each) => cache.ranks.get(each) ?? 0,
    cost
  ).more;
}

function resolveRowCache(
  element: HTMLElement,
  previous: RowMeasureCache | null | undefined,
  compactHeight: boolean,
  gap: number
): RowMeasureCache | null {
  if (
    previous !== undefined &&
    (previous === null ||
      (previous.compactHeight === compactHeight && previous.gap === gap))
  )
    return previous;
  return measureRowCache(element, compactHeight, gap);
}

export function bindRowOverflow(
  element: HTMLElement,
  setMore: (value: boolean) => void,
  setOpen: (value: boolean) => void
): () => void {
  const view = element.ownerDocument.defaultView;
  let cache: RowMeasureCache | null | undefined;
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
    const width = element.clientWidth;
    if (
      width === 0 ||
      (style.flexWrap !== 'nowrap' && style.flexWrap !== 'wrap-reverse')
    ) {
      reset();
      return;
    }
    const gap = Number.parseFloat(style.columnGap) || 0;
    const compactHeight = (view?.innerHeight ?? 0) <= COMPACT_ROW_MAX_HEIGHT;
    cache = resolveRowCache(element, cache, compactHeight, gap);
    if (cache === null) {
      reset();
      return;
    }
    const over = overflowFromCache(cache, width);
    applyRowOverflow(cache.commands, over);
    setMore(over.length > 0);
    if (over.length === 0) setOpen(false);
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
