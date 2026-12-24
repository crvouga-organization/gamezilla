import type { HarnessEmulator } from '@product/test-world-harness/emulators';
import type {
  ProductHarnessEmulator,
  ProductHarnessEmulatorElement,
} from '@platform/test-console-shared/ports';
import { openNotificationSession } from '@product/ui-shell-client/notification-session';

export const NOTIFICATIONS_EMULATOR_ID = 'notifications';
const NOTIFICATIONS_EMULATOR_TITLE = 'Notifications';

const NOTIFYING_SERVICES = [
  'twilio',
  'resend',
  'fcm',
  'ses',
  'sns',
  'customerio',
  'mailosaur',
  'slack',
  'cognito',
] as const;

type NotifyingService = (typeof NOTIFYING_SERVICES)[number];

type NotifyingEmulator = {
  readonly fetch: (request: Request) => Promise<Response>;
  readonly service: NotifyingService;
};

export function notifyingEmulators(
  emulators: readonly HarnessEmulator[]
): Record<string, NotifyingEmulator> {
  const found: Record<string, NotifyingEmulator> = {};
  for (const emulator of emulators) {
    const service = NOTIFYING_SERVICES.find((each) => each === emulator.id);
    if (service !== undefined)
      found[emulator.id] = {
        fetch: (request) => emulator.fetch(request),
        service,
      };
  }
  return found;
}

export function openNotificationsEmulator(
  emulators: () => readonly HarnessEmulator[]
): ProductHarnessEmulatorElement & { readonly element: HTMLElement } {
  return openNotificationSession(NOTIFICATIONS_EMULATOR_TITLE, () =>
    notifyingEmulators(emulators())
  );
}

export function sessionEmulators(args: {
  readonly harness: { emulators(): readonly HarnessEmulator[] };
  readonly emulatorDashboardUrl: (emulator: string) => string | null;
  readonly openNotifications?: () => ProductHarnessEmulatorElement;
}): readonly ProductHarnessEmulator[] {
  const vendors = args.harness.emulators().map((emulator) => ({
    id: emulator.id,
    title: emulator.title,
    dashboardUrl: args.emulatorDashboardUrl(emulator.id),
  }));
  if (args.openNotifications === undefined) return vendors;
  return [
    ...vendors,
    {
      id: NOTIFICATIONS_EMULATOR_ID,
      title: NOTIFICATIONS_EMULATOR_TITLE,
      dashboardUrl: null,
      open: args.openNotifications,
    },
  ];
}
