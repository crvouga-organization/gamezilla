import type { AppLifecycle } from '@pkgs/sync-engine-shared-ts/app-lifecycle';

export function onDeviceReturn(
  lifecycle: AppLifecycle
): (returned: () => void) => void {
  return (returned) => {
    lifecycle.subscribe((event) => {
      if (event === 'foreground' || event === 'online') returned();
    });
  };
}
