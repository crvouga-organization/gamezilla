import { focusedElement, moveFocus } from '@platform/ui-client/move-focus';

export {
  type AppRouter,
  type NavigationState,
  useDeviceBack,
  useLocalSearchParams,
  useNavigationState,
  useOptionalRouter,
  usePathname,
  useRouter,
} from '@platform/ui-client/app-router';
export {
  ExternalUrlProvider,
  type OpenExternalUrl,
  useOpenExternalUrl,
} from '@platform/ui-client/external-url';
export {
  type Href,
  normalizePath,
} from '@platform/ui-shared/href';

type NavigationHandoff = {
  readonly replacement: HTMLElement;
  readonly restoreTo: HTMLElement | null;
  readonly reveal?: boolean;
};

function revealFocused(handoff: NavigationHandoff): void {
  const target = handoff.restoreTo;
  if (handoff.reveal !== true || target === null) return;
  if (target.ownerDocument.activeElement !== target) return;
  if ('scrollIntoView' in target)
    target.scrollIntoView({
      block: 'nearest',
      inline: 'nearest',
      behavior: 'instant',
    });
}

export function commitNavigation(
  scope: 'destination' | 'within-page',
  commit: () => void,
  handoff?: NavigationHandoff
): void {
  if (scope === 'destination') {
    const active = document.activeElement;
    if (active instanceof HTMLElement) active.blur();
  }
  if (scope === 'within-page' && handoff) {
    const page = handoff.replacement.ownerDocument;
    const lostFocus = () => {
      const active = focusedElement(page);
      return !active?.isConnected || active === page.body;
    };
    if (!lostFocus()) {
      revealFocused(handoff);
      return;
    }
    commit();
    if (lostFocus() || focusedElement(page) === handoff.replacement) {
      moveFocus(handoff.restoreTo, { preventScroll: true });
    }
    revealFocused(handoff);
    return;
  }
  commit();
}
