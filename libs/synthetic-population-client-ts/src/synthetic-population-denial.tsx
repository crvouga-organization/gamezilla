import {
  ADMINISTRATION_PATH,
  OBSERVATORY_PATH,
} from '@libs/observatory-shared-ts/observatory-routes';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Page } from '@pkgs/ui-semantic-client-ts/semantic-page';
import type { DenialView } from '@pkgs/ui-semantic-client-ts/semantic-state';
import { Restriction } from '@pkgs/ui-semantic-client-ts/semantic-state';

import type { JSX } from '@solidjs/web';

/**
 * The Synthetic Population panel's denied screen, shared by its routes: a person
 * without the route's permission sees the resolved denial and nothing else.
 */
export function SyntheticPopulationDenial(props: {
  denial: DenialView;
}): JSX.Element {
  return (
    <Page
      purpose="document"
      route="synthetic-population-permission"
      trail={[
        { name: <Trans>Administration</Trans>, href: ADMINISTRATION_PATH },
        { name: <Trans>User Observatory</Trans>, href: OBSERVATORY_PATH },
        { name: <Trans>Synthetic Population</Trans> },
      ]}
    >
      <Restriction denial={props.denial} />
    </Page>
  );
}
