import { Trans } from '@platform/lingui-solid-client/macro';
import { Loading } from '@platform/ui-semantic-client/semantic-state';
import { OpeningHandles as Handles } from '@product/test-ids-shared/opening-handles';

import type { JSX } from '@solidjs/web';

/** Session progress for embedded apps, account changes and screens whose code
 * has not arrived. It shows progress immediately. Browser openings keep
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
