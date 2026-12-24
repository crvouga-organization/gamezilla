import { Trans } from '@platform/lingui-solid-client/macro';
import { Page } from '@platform/ui-semantic-client/semantic-page';
import type { DenialView } from '@platform/ui-semantic-client/semantic-state';
import { Restriction } from '@platform/ui-semantic-client/semantic-state';
import { ADMINISTRATION_PATH } from '@product/observatory-shared/observatory-routes';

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
