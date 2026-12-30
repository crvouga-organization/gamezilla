import { DeviceTasks } from '@platform/design-system-client/design-system-commands';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { DEV_INSPECTOR_ENABLED } from '@product/app-config-shared/test-hooks';
import {
  bugReportAnnotateCommand,
  bugReportCommand,
} from '@product/feedback-client/request-bug-report';
import { Handles } from '@product/test-ids-shared/handles';
import {
  type SearchableTask,
  TaskSearch,
  useAvailableTasks,
} from '@product/ui-shell-client/tasks';
import type { JSX } from '@solidjs/web';

import { useOfflinePreference } from './offline-preference';
import { usePerfHudPreference } from './perf-hud-preference';

const NAV_TARGETS: readonly {
  readonly href: string;
  readonly title: string;
}[] = [
  { href: '/', title: 'Spaces' },
  { href: '/search', title: 'Search' },
  { href: '/notifications', title: 'Notifications' },
  { href: '/profile', title: 'Profile' },
  { href: '/more', title: 'Settings' },
  { href: '/more/performance', title: 'Performance' },
  { href: '/more/about', title: 'About' },
  { href: '/more/account', title: 'Account' },
  { href: '/more/billing', title: 'Billing' },
  { href: '/more/usage', title: 'Usage' },
  { href: '/more/sync', title: 'Sync' },
  { href: '/more/troubleshooting', title: 'Connection status' },
  ...(DEV_INSPECTOR_ENABLED
    ? [
        { href: '/client/sql', title: 'Client SQL' },
        { href: '/client/events', title: 'Client events' },
      ]
    : []),
];

function NavigationCommands(): JSX.Element {
  const { t } = useLingui();
  const router = useRouter();
  useAvailableTasks(() =>
    NAV_TARGETS.map((node): SearchableTask => {
      const label =
        node.href === '/more/billing'
          ? t`Billing`
          : node.href === '/more/usage'
            ? t`Usage`
            : node.title;
      return {
        id: `nav:${node.href}`,
        title: t`Go to ${label}`,
        category: t`Navigation`,
        run: () => {
          router.push(node.href);
        },
      };
    })
  );
  return null;
}

function PerformanceCommands(): JSX.Element {
  const { t } = useLingui();
  const { enabled, setEnabled } = usePerfHudPreference();
  useAvailableTasks(() => [
    {
      id: 'perf-hud-show',
      title: t`Show performance monitor`,
      category: t`Developer`,
      operation: 'performance',
      keywords: [t`fps`, t`inp`, t`jank`, t`hud`, t`perf`],
      visible: !enabled(),
      run: () => setEnabled(true),
    },
    {
      id: 'perf-hud-hide',
      title: t`Hide performance monitor`,
      category: t`Developer`,
      operation: 'performance',
      keywords: [t`fps`, t`inp`, t`jank`, t`hud`, t`perf`],
      visible: enabled(),
      run: () => setEnabled(false),
    },
  ]);
  return null;
}

function BugReportCommands(): JSX.Element {
  const { t } = useLingui();
  useAvailableTasks(() => [
    bugReportCommand({ title: t`Send feedback`, category: t`Help` }),
    bugReportAnnotateCommand({
      title: t`Pinpoint and annotate screen`,
      category: t`Help`,
    }),
  ]);
  return null;
}

function NetworkCommands(): JSX.Element {
  const { t } = useLingui();
  const { offline, setOffline } = useOfflinePreference();
  useAvailableTasks(() => [
    {
      id: 'network-work-offline',
      title: t`Work offline`,
      category: t`Connectivity`,
      operation: 'disconnect',
      keywords: [t`offline`, t`disconnect`, t`network`],
      visible: !offline(),
      run: () => setOffline(true),
    },
    {
      id: 'network-work-online',
      title: t`Work online`,
      category: t`Connectivity`,
      operation: 'connect',
      keywords: [t`online`, t`connect`, t`network`],
      visible: offline(),
      run: () => setOffline(false),
    },
  ]);
  return null;
}

export function AppCommands(): JSX.Element {
  return (
    <>
      <NavigationCommands />
      <DeviceTasks />
      <PerformanceCommands />
      <NetworkCommands />
      <BugReportCommands />
    </>
  );
}

export function AppCommandPalette(): JSX.Element {
  return (
    <>
      <AppCommands />
      <TaskSearch
        subject="application"
        testId={Handles.commandPalette}
        queryId={Handles.commandPaletteInput}
      />
    </>
  );
}
