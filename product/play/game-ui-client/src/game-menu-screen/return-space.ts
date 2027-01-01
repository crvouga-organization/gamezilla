import { createSteadyEffect } from '@platform/clock-client/steady';
import { createFrameResizeObserver } from '@platform/ui-client/observe-element-resize';
import { useContainedPortalHost } from '@platform/ui-client/overlay-portal';
import { useScreenActive } from '@platform/ui-client/screen-focus';
import { spacing } from '@platform/ui-shared/scale';
import { createSignal } from 'solid-js';

function watchReturnSpace(list: HTMLElement, portals: HTMLElement) {
  const scroll = list.closest<HTMLElement>('[data-component="ScrollView"]');
  const menu = scroll?.parentElement;
  const view = list.ownerDocument.defaultView;
  if (!scroll || !menu || !view) return;

  let stack: Element | null = null;
  const measure = () => {
    const card = stack?.getBoundingClientRect();
    const room = menu.getBoundingClientRect();
    const overlap =
      card &&
      card.left < room.right &&
      card.right > room.left &&
      card.bottom > room.top
        ? Math.ceil(room.bottom - card.top)
        : 0;
    scroll.style.marginBlockEnd =
      overlap > 0 ? `${overlap + spacing[2]}px` : '';
    const focused = list.ownerDocument.activeElement;
    if (overlap > 0 && focused && list.contains(focused))
      focused.scrollIntoView({ block: 'nearest' });
  };
  const resize = createFrameResizeObserver(view, measure);
  const connect = () => {
    const host = portals.querySelector(':scope > [data-toast-host="bottom"]');
    if (host) changes.observe(host, { childList: true, subtree: true });
    const next =
      host
        ?.querySelector('[data-component="ReturnToGame"][data-scope="space"]')
        ?.closest('[data-component="ToastStack"]') ?? null;
    if (next === stack) return;
    stack = next;
    resize?.disconnect();
    if (host && stack) {
      resize?.observe(menu);
      resize?.observe(host);
      resize?.observe(portals);
    }
    measure();
  };
  const changes = new MutationObserver(connect);
  changes.observe(portals, { childList: true });
  connect();
  return () => {
    changes.disconnect();
    resize?.disconnect();
    scroll.style.marginBlockEnd = '';
  };
}

export function useMenuReturnSpace() {
  const active = useScreenActive();
  const portal = useContainedPortalHost();
  const [list, setList] = createSignal<HTMLUListElement>();
  createSteadyEffect(
    () => ({ list: active() ? list() : undefined, portal: portal() }),
    ({ list, portal }) =>
      list && watchReturnSpace(list, portal ?? list.ownerDocument.body)
  );
  return setList;
}
