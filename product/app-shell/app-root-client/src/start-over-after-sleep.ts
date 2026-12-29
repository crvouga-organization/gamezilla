import type { PageLifecycle } from '@platform/browser-shared/page-lifecycle';
import { reloadApp } from '@product/app-root-shared/reload-app';
import { onCleanup } from 'solid-js';

export function useStartOverAfterSleep(
  page: PageLifecycle,
  isStarting: () => boolean
): {
  readonly wasPutToSleep: () => boolean;
} {
  const life = new AbortController();
  const { signal } = life;
  let wasPutToSleep = false;
  const fallAsleep = (): void => {
    wasPutToSleep ||= isStarting();
  };
  const wake = (): void => {
    if (wasPutToSleep) reloadApp();
  };
  page.onFreeze(fallAsleep, { first: true, signal });
  page.onLeave(fallAsleep, { first: true, signal });
  page.onResume(wake, { signal });
  page.onReturn(wake, { signal });
  onCleanup(() => life.abort());
  return { wasPutToSleep: () => wasPutToSleep };
}
