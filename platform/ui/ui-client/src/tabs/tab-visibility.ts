export function revealTab(tab: HTMLElement): void {
  const row = tab.parentElement;
  if (!row) return;
  const viewport = row.getBoundingClientRect();
  const target = tab.getBoundingClientRect();
  if (target.left < viewport.left) {
    row.scrollLeft += Math.floor(target.left - viewport.left);
  } else if (target.right > viewport.right) {
    row.scrollLeft += Math.ceil(target.right - viewport.right);
  }
}

function edgeFade(hidden: number, spaceBeforeSelection: number): string {
  if (hidden <= 0.5) return '0px';
  if (spaceBeforeSelection < -0.5) return 'var(--ui-space-lg)';
  return `min(var(--ui-space-lg), ${Math.max(0, spaceBeforeSelection)}px)`;
}

function showOverflow(
  row: HTMLElement,
  selected: HTMLElement | undefined
): boolean {
  const first = row.firstElementChild?.getBoundingClientRect();
  const last = row.lastElementChild?.getBoundingClientRect();
  if (!first || !last) return false;
  const viewport = row.getBoundingClientRect();
  const current = selected?.getBoundingClientRect();
  row.style.setProperty(
    '--tabs-left',
    edgeFade(
      viewport.left - Math.min(first.left, last.left),
      (current?.left ?? viewport.right) - viewport.left
    )
  );
  row.style.setProperty(
    '--tabs-right',
    edgeFade(
      Math.max(first.right, last.right) - viewport.right,
      viewport.right - (current?.right ?? viewport.left)
    )
  );
  return (
    current !== undefined &&
    (current.left >= viewport.right || current.right <= viewport.left)
  );
}

function typeScale(style: string | null) {
  return style
    ?.match(
      /(?:^|;)\s*(?:font-size|--ui-(?:font-size|leading)-[\w-]+)\s*:[^;]+/g
    )
    ?.join('');
}

function watchLayout(row: HTMLElement, fit: () => void) {
  if (typeof MutationObserver === 'undefined') return undefined;
  const root = row.ownerDocument.documentElement;
  const ancestor = row.parentElement?.closest('[dir]') ?? root;
  const observer = new MutationObserver((changes) => {
    const current = typeScale(root.getAttribute('style'));
    if (
      changes.some(
        (change) =>
          change.attributeName === 'dir' ||
          typeScale(change.oldValue) !== current
      )
    )
      fit();
  });
  const options = { attributeFilter: ['dir'] };
  observer.observe(row, options);
  if (ancestor !== root) observer.observe(ancestor, options);
  observer.observe(root, {
    attributeFilter: ['dir', 'style'],
    attributeOldValue: true,
  });
  return observer;
}

export type TabVisibilityController = {
  readonly syncSelection: (index: number) => void;
  readonly dispose: () => void;
};

export function createTabVisibilityController(
  row: HTMLElement,
  onResize?: () => void
): TabVisibilityController {
  let selectedIndex = -1;
  let browsing = false;
  let width = 0;
  let contentWidth = 0;
  const selectedTab = (): HTMLElement | undefined =>
    selectedIndex < 0
      ? undefined
      : row.querySelectorAll<HTMLElement>('[role="tab"]')[selectedIndex];
  const scroll = (): void => {
    const away = showOverflow(row, selectedTab());
    if (width === row.clientWidth && contentWidth === row.scrollWidth)
      browsing = away;
  };
  const fit = (): void => {
    const tab = selectedTab();
    if (tab && !browsing) revealTab(tab);
    width = row.clientWidth;
    contentWidth = row.scrollWidth;
    if (!showOverflow(row, tab)) browsing = false;
    onResize?.();
  };
  const layout = watchLayout(row, fit);
  const resize =
    typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(fit);
  resize?.observe(row);
  for (const tab of row.querySelectorAll<HTMLElement>('[role="tab"]')) {
    resize?.observe(tab);
  }
  row.addEventListener('scroll', scroll, { passive: true });
  return {
    syncSelection: (index) => {
      selectedIndex = index;
      browsing = false;
      const tab = selectedTab();
      if (tab) revealTab(tab);
      width = row.clientWidth;
      contentWidth = row.scrollWidth;
      showOverflow(row, tab);
    },
    dispose: () => {
      layout?.disconnect();
      resize?.disconnect();
      row.removeEventListener('scroll', scroll);
    },
  };
}

export function followSelectedTab(row: HTMLElement, index: number): () => void {
  const controller = createTabVisibilityController(row);
  controller.syncSelection(index);
  return controller.dispose;
}
