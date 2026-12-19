import { Handles } from '@libs/test-ids-shared-ts/handles';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Loading } from '@pkgs/ui-semantic-client-ts/semantic-state';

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
