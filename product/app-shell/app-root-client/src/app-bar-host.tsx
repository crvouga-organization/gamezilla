import {
  usePathname,
  useRouter,
} from '@platform/ui-semantic-client/semantic-navigation';
import { Visit } from '@platform/ui-semantic-client/semantic-page';
import type { JSX } from '@solidjs/web';
import { createMemo, For } from 'solid-js';
import { AppBarView } from './app-bar-view';
import { useAppTabs } from './app-tabs';

/** `AppBarView` over the router, the tabs and the frame's account menu. */
export function AppBarHost(): JSX.Element {
  const router = useRouter();
  const pathname = usePathname();
  const tabs = useAppTabs();
  return (
    <AppBarView
      tabs={tabs()}
      pathname={pathname()}
      onSelect={(tab) => {
        if (pathname() !== tab.href) router.push(tab.href);
      }}
    />
  );
}

/**
 * The destinations a sub keeps in sight inside a space (the notifications
 * bell and its unread badge), as labeled keys on wide layouts and icon
 * buttons on compact layouts, matching the `SpaceBar` tools.
 */
export function SpaceBarDestinations(): JSX.Element {
  const router = useRouter();
  const tabs = useAppTabs();
  const shown = createMemo(() => tabs().filter((tab) => tab.showInSpaceBar));
  return (
    <For each={shown()} keyed={(tab) => tab.name}>
      {(tab) => (
        <Visit
          label={tab().label}
          run={() => router.push(tab().href)}
          testId={`${tab().testID}-space-bar`}
          destination={tab().destination}
        />
      )}
    </For>
  );
}
