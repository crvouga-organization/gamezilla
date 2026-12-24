import {
  ADMINISTRATION_PATH,
  OBSERVATORY_PATH,
} from '@product/observatory-shared/observatory-routes';
import { Trans } from '@platform/lingui-solid-client/macro';
import { Page } from '@platform/ui-semantic-client/semantic-page';
import type { DenialView } from '@platform/ui-semantic-client/semantic-state';
import { Restriction } from '@platform/ui-semantic-client/semantic-state';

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
