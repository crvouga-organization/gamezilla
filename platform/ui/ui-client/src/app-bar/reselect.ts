export function scrollActiveTabPaneToTop(
  target: HTMLElement,
  behavior: ScrollBehavior
): void {
  const frame =
    target.closest('[data-component="AppFrame"]') ?? target.ownerDocument;
  const scrollers = frame.querySelectorAll<HTMLElement>(
    '[data-tab-active="true"]:not([data-tab-pane="__tabs__"]) :is(.scroll, [data-component="VirtualList"])'
  );
  for (const scroller of scrollers) {
    if (
      scroller.scrollTop <= 0 ||
      scroller.closest('[hidden], [inert], [data-tab-active="false"]')
    )
      continue;
    if (typeof scroller.scrollTo === 'function')
      scroller.scrollTo({ top: 0, behavior });
    else scroller.scrollTop = 0;
  }
}
