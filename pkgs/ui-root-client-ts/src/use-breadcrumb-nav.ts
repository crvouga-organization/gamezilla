import type { Href } from '@pkgs/ui-root-shared-ts/href';
import { releaseWebFocus } from '@pkgs/ui-root-shared-ts/release-web-focus';
import { type AppRouter, useRouter } from './app-router/index';

export function useBreadcrumbNav(): (fallbackHref: Href) => () => void {
  const router = useRouter();
  return (fallbackHref) => () =>
    changeDestination(router, { returnTo: fallbackHref });
}

export function changeDestination(
  router: AppRouter,
  intent: { visit: Href } | { returnTo: Href }
): void {
  releaseWebFocus();
  if ('visit' in intent) router.push(intent.visit);
  else if (router.canGoBack()) router.back();
  else router.replace(intent.returnTo);
}
