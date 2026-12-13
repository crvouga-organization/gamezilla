import type { ServiceInput } from '@crvouga/mockingbird-notifications';
import { createSessionHost } from './private-content-host';

export function openNotificationSession(
  title: string,
  services: () => Record<string, ServiceInput>
): { readonly element: HTMLElement; readonly dispose: () => void } {
  const element = createSessionHost(document);
  let close: (() => void) | null = null;
  let disposed = false;
  const load = async (): Promise<void> => {
    const [{ createNotificationHarness }, { mountNotifications }] =
      await Promise.all([
        import('@crvouga/mockingbird-notifications'),
        import('@crvouga/mockingbird-notifications/ui'),
      ]);
    if (disposed) return;
    const harness = createNotificationHarness({
      services: services(),
    });
    const ui = (() => {
      try {
        return mountNotifications(element, { harness, title });
      } catch (error) {
        harness.close();
        throw error;
      }
    })();
    close = () => {
      ui.destroy();
      harness.close();
    };
  };
  void load().catch((error: unknown) => {
    if (disposed) return;
    element.setAttribute('role', 'alert');
    element.textContent = `The notification screens could not be loaded: ${
      error instanceof Error ? error.message : String(error)
    }`;
  });
  return {
    element,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      close?.();
    },
  };
}
