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
): void {
  const first = row.firstElementChild?.getBoundingClientRect();
  const last = row.lastElementChild?.getBoundingClientRect();
  if (!first || !last) return;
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
}

function watchDirection(row: HTMLElement, fit: () => void) {
  if (typeof MutationObserver === 'undefined') return undefined;
  const observer = new MutationObserver(fit);
  const ancestor =
    row.parentElement?.closest('[dir]') ?? row.ownerDocument.documentElement;
  const options = { attributeFilter: ['dir'] };
  observer.observe(row, options);
  observer.observe(ancestor, options);
  return observer;
}

export function followSelectedTab(row: HTMLElement, index: number): () => void {
  const tabs = row.querySelectorAll<HTMLElement>('[role="tab"]');
  const selected = tabs[index];
  const scroll = () => showOverflow(row, selected);
  const fit = () => {
    if (selected) revealTab(selected);
    scroll();
  };
  fit();
  const direction = watchDirection(row, fit);
  const resize =
    typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(fit);
  resize?.observe(row);
  for (const tab of tabs) resize?.observe(tab);
  row.addEventListener('scroll', scroll);
  return () => {
    direction?.disconnect();
    resize?.disconnect();
    row.removeEventListener('scroll', scroll);
  };
}
