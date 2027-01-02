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
export { useRegisterModalPrefixes } from '@platform/ui-client/navigation-transition';
export {
  type Href,
  normalizePath,
} from '@platform/ui-shared/href';

export function commitNavigation(
  scope: 'destination' | 'within-page',
  commit: () => void,
  handoff?: {
    readonly replacement: HTMLElement;
    readonly restoreTo: HTMLElement | null;
  }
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
    if (!lostFocus()) return;
    commit();
    if (lostFocus() || focusedElement(page) === handoff.replacement) {
      moveFocus(handoff.restoreTo, { preventScroll: true });
    }
    return;
  }
  commit();
}
