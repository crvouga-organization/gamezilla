export {
  type AppRouter,
  type NavigationState,
  useDeviceBack,
  useLocalSearchParams,
  useNavigationState,
  useOptionalRouter,
  usePathname,
  useRouter,
} from '@pkgs/ui-root-client-ts/app-router';
export {
  ExternalUrlProvider,
  type OpenExternalUrl,
  useOpenExternalUrl,
} from '@pkgs/ui-root-client-ts/external-url';
export {
  type Href,
  normalizePath,
} from '@pkgs/ui-root-shared-ts/href';

export function commitNavigation(
  scope: 'destination' | 'within-page',
  commit: () => void
): void {
  if (scope === 'destination') {
    const active = document.activeElement;
    if (active instanceof HTMLElement) active.blur();
  }
  commit();
}
