import type { Href } from '@platform/ui-shared/href';
import { releaseWebFocus } from '@platform/ui-shared/release-web-focus';
import {
  type AppRouter,
  useOptionalRouter,
  useRouter,
} from './app-router/index';
import type { ScreenBaseBreadcrumb } from './screen-base-types';

export function useBreadcrumbNav(): (fallbackHref: Href) => () => void {
  const router = useRouter();
  return (fallbackHref) => () =>
    changeDestination(router, { returnTo: fallbackHref });
}

export function changeDestination(
  router: AppRouter,
  intent: { visit: Href } | { returnTo: Href } | { leaveFor: Href }
): void {
  releaseWebFocus();
  if ('visit' in intent) router.push(intent.visit);
  else if ('leaveFor' in intent) router.replace(intent.leaveFor);
  else if (router.canGoBack()) router.back();
  else router.replace(intent.returnTo);
}

type BreadcrumbClickResolver = (
  crumb: ScreenBaseBreadcrumb
) => (() => void) | undefined;

export function useBreadcrumbClick(
  navigation: 'back' | 'ancestor' = 'back'
): BreadcrumbClickResolver {
  const router = useOptionalRouter();
  return (crumb) => {
    if (crumb.onClick !== undefined) return crumb.onClick;
    const href = crumb.href;
    if (href === undefined) return undefined;
    return () => {
      if (router === undefined)
        throw new Error('Breadcrumb href requires AppRouterProvider');
      changeDestination(
        router,
        navigation === 'ancestor' ? { visit: href } : { returnTo: href }
      );
    };
  };
}
