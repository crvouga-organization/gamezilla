import type { Href } from '@platform/ui-shared/href';
import { releaseWebFocus } from '@platform/ui-shared/release-web-focus';
import { type AppRouter, useRouter } from './app-router/index';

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
