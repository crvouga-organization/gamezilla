import { Trans } from '@platform/lingui-solid-client/macro';
import { Page } from '@platform/ui-semantic-client/semantic-page';
import type { JSX } from '@solidjs/web';

export type ClientSqlScreenViewProps = {
  /** The SQL notebook over this device's local database. */
  readonly notebook: JSX.Element;
};

/**
 * `/client/sql`, presentational: the Settings breadcrumbs around a SQL
 * notebook on this device's local database. `ClientSqlRoute` supplies the
 * notebook wired to the live SQL client and its saved cells.
 */
export function ClientSqlScreenView(
  props: ClientSqlScreenViewProps
): JSX.Element {
  return (
    <Page
      purpose="workbench"
      route="client-sql"
      trail={[
        { name: <Trans>Profile</Trans>, href: '/profile' },
        { name: <Trans>Settings</Trans>, href: '/more' },
        { name: <Trans>Client SQL</Trans> },
      ]}
    >
      {props.notebook}
    </Page>
  );
}
