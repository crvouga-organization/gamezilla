import { Trans } from '@platform/lingui-solid-client/macro';
import {
  normalizePath,
  usePathname,
} from '@platform/ui-semantic-client/semantic-navigation';
import {
  type Ancestor,
  Page,
} from '@platform/ui-semantic-client/semantic-page';
import {
  Loading,
  LoadingName,
} from '@platform/ui-semantic-client/semantic-state';
import { isAppTabActive } from '@product/app-root-shared/is-app-tab-active';
import { OpeningHandles as Handles } from '@product/test-ids-shared/opening-handles';

import type { JSX } from '@solidjs/web';
import { createMemo } from 'solid-js';
import { useAppTabs } from './app-tabs';

/** Session progress for embedded apps, account changes and screens whose code
 * has not arrived. It shows progress once the wait is long enough to notice. Browser openings keep
 * their interactive document until the selected route or recovery mounts. */
export function BootLoadingShell(): JSX.Element {
  return (
    <Loading
      scope="page"
      caption={<Trans>Opening saved data…</Trans>}
      dataSet={{ testid: Handles.bootLoading }}
    />
  );
}

/**
 * What a screen shows while its code is still on its way: a header with the
 * account menu and the way back to the tab the screen belongs to, then the
 * wait. A slow or lost download never leaves anybody on a page without an
 * exit. A late part inside a screen that already stands shows only the wait.
 */
export function ScreenOnItsWay(): JSX.Element {
  const tabs = useAppTabs();
  const pathname = usePathname();
  const trail = createMemo((): readonly Ancestor[] => {
    const path = normalizePath(pathname());
    const tab =
      tabs().find((entry) =>
        isAppTabActive(entry.href, path, entry.alsoActiveUnder)
      ) ?? tabs().find((entry) => entry.href === '/');
    const here = {
      name: (
        <LoadingName>
          <Trans>Loading…</Trans>
        </LoadingName>
      ),
    };
    if (tab === undefined) return [here];
    return tab.href === path
      ? [{ name: tab.label }]
      : [{ name: tab.label, href: tab.href }, here];
  });
  return (
    <Page purpose="arriving" route="on-its-way" trail={trail()}>
      <BootLoadingShell />
    </Page>
  );
}
