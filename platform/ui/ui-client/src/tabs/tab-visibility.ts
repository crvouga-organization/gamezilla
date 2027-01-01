/** Scroll only the strip. An ancestor may be showing a different part of the profile. */
export function revealTab(tab: HTMLElement): void {
  const row = tab.parentElement;
  if (!row) return;
  const viewport = row.getBoundingClientRect();
  const target = tab.getBoundingClientRect();
  // Physical edges also work with the negative scrollLeft of an RTL row.
  if (target.left < viewport.left) {
    row.scrollLeft += Math.floor(target.left - viewport.left);
  } else if (target.right > viewport.right) {
    row.scrollLeft += Math.ceil(target.right - viewport.right);
  }
}

function showOverflow(row: HTMLElement): void {
  const first = row.firstElementChild?.getBoundingClientRect();
  const last = row.lastElementChild?.getBoundingClientRect();
  if (!first || !last) return;
  const viewport = row.getBoundingClientRect();
  row.toggleAttribute('data-more-left', Math.min(first.left, last.left) < viewport.left - 0.5);
  row.toggleAttribute('data-more-right', Math.max(first.right, last.right) > viewport.right + 0.5);
}

export function followSelectedTab(row: HTMLElement, index: number): () => void {
  const tabs = row.querySelectorAll<HTMLElement>('[role="tab"]');
  const selected = tabs[index];
  const fit = () => {
    if (selected) revealTab(selected);
    showOverflow(row);
  };
  fit();
  // A font change or a badge on an earlier tab can shift the selection
  // without changing the selected button's width or the viewport.
  const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(fit);
  observer?.observe(row);
  for (const tab of tabs) observer?.observe(tab);
  // A swipe should let the user explore the other tabs freely.
  const scroll = () => showOverflow(row);
  row.addEventListener('scroll', scroll);
  return () => {
    observer?.disconnect();
    row.removeEventListener('scroll', scroll);
  };
}
