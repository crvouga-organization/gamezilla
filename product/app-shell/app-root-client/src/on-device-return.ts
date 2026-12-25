import type { AppLifecycle } from '@platform/sync-engine-shared/app-lifecycle';

export function onDeviceReturn(
  lifecycle: AppLifecycle
): (returned: () => void) => void {
  return (returned) => {
    lifecycle.subscribe((event) => {
      if (event === 'foreground' || event === 'online') returned();
    });
  };
}
