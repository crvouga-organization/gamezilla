import { createFrameResizeObserver } from '@pkgs/ui-root-client-ts/observe-element-resize';

export const MORE_COMMANDS = 'game-command-more';
const COMMAND_MIN_WIDTH = 60;
const RANK = { menu: 0, step: 10, command: 100, destructive: 1000 } as const;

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

function commandList(row: HTMLElement): readonly HTMLElement[] {
  return [...row.querySelectorAll<HTMLElement>('.btn')].filter(
    (command) => command.dataset['testid'] !== MORE_COMMANDS
  );
}

type CommandWidthsCache = {
  readonly commands: readonly HTMLElement[];
  readonly key: string;
  readonly widths: ReadonlyMap<HTMLElement, number>;
};

function sameCommands(
  a: readonly HTMLElement[],
  b: readonly HTMLElement[]
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function widthCacheKey(
  style: CSSStyleDeclaration,
  view: Window | null
): string {
  const shortViewport =
    view !== null && view.innerHeight > 0 && view.innerHeight <= 560;
  return `${style.fontSize}|${style.columnGap}|${shortViewport ? '1' : '0'}`;
}

function overflowingCommands(
  row: HTMLElement,
  commands: readonly HTMLElement[],
  cache: CommandWidthsCache | undefined,
  view: Window | null
): {
  readonly more: readonly HTMLElement[];
  readonly cache: CommandWidthsCache | undefined;
} {
  if (commands.length < 2) return { more: [], cache };
  const style = getComputedStyle(row);
  const width = row.clientWidth;
  if (
    width === 0 ||
    (style.flexWrap !== 'nowrap' && style.flexWrap !== 'wrap-reverse')
  )
    return { more: [], cache };
  const gap = Number.parseFloat(style.columnGap) || 0;
  const key = widthCacheKey(style, view);
  const nextCache =
    cache?.key === key && sameCommands(cache.commands, commands)
      ? cache
      : { commands, key, widths: naturalWidths(row, commands) };
  const widths = nextCache.widths;
  const cost = (command: HTMLElement) => (widths.get(command) ?? 0) + gap;
  if (commands.reduce((sum, command) => sum + cost(command), -gap) <= width)
    return { more: [], cache: nextCache };
  const ranks = new Map(
    commands.map((each, at) => [each, commandRank(each, at)])
  );
  return {
    more: fitWithMore(
      commands,
      width - COMMAND_MIN_WIDTH,
      (each) => ranks.get(each) ?? 0,
      cost
    ).more,
    cache: nextCache,
  };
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
  if (node instanceof HTMLElement && node.dataset['testid'] === MORE_COMMANDS)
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
  let frame: number | null = null;
  let cachedWidths: CommandWidthsCache | undefined;
  const cancelFrame = (): void => {
    if (frame === null) return;
    view?.cancelAnimationFrame(frame);
    frame = null;
  };
  const fit = (): void => {
    cancelFrame();
    if (!element.isConnected) return;
    const commands = commandList(element);
    const result = overflowingCommands(element, commands, cachedWidths, view);
    cachedWidths = result.cache;
    applyOverflowMarks(commands, result.more);
    onMore(result.more.length > 0);
  };
  const scheduleFit = (): void => {
    if (view === null || typeof view.requestAnimationFrame !== 'function') {
      fit();
      return;
    }
    if (frame !== null) return;
    frame = view.requestAnimationFrame(() => {
      frame = null;
      fit();
    });
  };
  const resized =
    view !== null
      ? createFrameResizeObserver(view, fit)
      : new ResizeObserver(fit);
  const changed = new MutationObserver((records) => {
    if (!onlyMoreButtonMutations(records)) {
      cachedWidths = undefined;
      scheduleFit();
    }
  });
  resized?.observe(element);
  changed.observe(element, {
    childList: true,
    subtree: true,
    characterData: true,
  });
  scheduleFit();
  return () => {
    cancelFrame();
    resized?.disconnect();
    changed.disconnect();
  };
}
