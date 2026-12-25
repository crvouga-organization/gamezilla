import { ADMINISTRATION_PATH } from '@libs/observatory-shared-ts/observatory-routes';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Page } from '@pkgs/ui-semantic-client-ts/semantic-page';
import type { DenialView } from '@pkgs/ui-semantic-client-ts/semantic-state';
import { Restriction } from '@pkgs/ui-semantic-client-ts/semantic-state';

import type { JSX } from '@solidjs/web';

/**
 * The User Observatory's denied screen, shared by its routes: a person
 * without the route's permission sees the resolved denial and nothing else.
 */
export function ObservatoryDenial(props: { denial: DenialView }): JSX.Element {
  return (
    <Page
      purpose="document"
      route="observatory-permission"
      trail={[
        { name: <Trans>Administration</Trans>, href: ADMINISTRATION_PATH },
        { name: <Trans>User Observatory</Trans> },
      ]}
    >
      <Restriction denial={props.denial} />
    </Page>
  );
}
