import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import {
  Collection,
  Entry,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { Page } from '@pkgs/ui-semantic-client-ts/semantic-page';
import {
  type DenialView,
  Restriction,
  Subject,
} from '@pkgs/ui-semantic-client-ts/semantic-state';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

export type AdminDashboardScreenViewProps = {
  readonly reports?: JSX.Element;
  /** Set when the person may not administer; replaces the dashboard. */
  readonly reports?: JSX.Element;
  readonly denial?: DenialView | undefined;
  /** Absent when the person may not open the observatory; hides its row. */
  readonly onObservatory?: (() => void) | undefined;
  /** Absent when the person may not view the population; hides its row. */
  readonly onPopulation?: (() => void) | undefined;
  /** Absent when the person may not manage puzzles; hides its row. */
  readonly onPuzzles?: (() => void) | undefined;
  readonly onSignOut: () => void;
};

function AdminDenial(props: { denial: DenialView }): JSX.Element {
  return (
    <Page
      purpose="document"
      route="admin-denied"
      trail={[{ name: <Trans>Administration</Trans> }]}
    >
      <Restriction denial={props.denial} />
    </Page>
  );
}

function PeopleSection(props: {
  readonly administration: AdminDashboardScreenViewProps;
}): JSX.Element {
  return (
    <Collection scope="topic" title={<Trans>People and activity</Trans>}>
      <Show when={props.administration.onObservatory}>
        {(open) => (
          <Entry
            behavior="open"
            identity={<Subject subject="stats" />}
            title={<Trans>User Observatory</Trans>}
            description={
              <Trans>See who is online and watch a live session</Trans>
            }
            run={() => open()()}
          />
        )}
      </Show>
      <Show when={props.administration.onPopulation}>
        {(open) => (
          <Entry
            behavior="open"
            identity={<Subject subject="automation" />}
            title={<Trans>Synthetic Population</Trans>}
            description={
              <Trans>
                Inspect users and workers, review events, and manage the
                population
              </Trans>
            }
            run={() => open()()}
          />
        )}
      </Show>
    </Collection>
  );
}

function AdminDashboardMenu(props: {
  readonly administration: AdminDashboardScreenViewProps;
}): JSX.Element {
  return (
    <Page
      purpose="settings"
      route="admin-dashboard"
      trail={[{ name: <Trans>Administration</Trans> }]}
      actions={[
        {
          task: 'sign-out',
          label: <Trans>Sign out</Trans>,
          run: () => props.administration.onSignOut(),
        },
      ]}
    >
      <PeopleSection administration={props.administration} />
      {props.administration.reports}
      <Collection scope="topic" title={<Trans>Game content</Trans>}>
        <Show when={props.administration.onPuzzles}>
          {(open) => (
            <Entry
              behavior="open"
              identity={<Subject subject="puzzle" />}
              title={<Trans>Puzzle catalogues</Trans>}
              description={
                <Trans>
                  Choose a game, save its puzzle file and load its puzzles
                </Trans>
              }
              run={() => open()()}
            />
          )}
        </Show>
      </Collection>
    </Page>
  );
}

/**
 * Home screen for signed-in administrators. Each menu row opens a tool through
 * its callback, and the Sign out action opens the account confirmation. Its
 * denied state replaces it.
 */
export function AdminDashboardScreenView(
  props: AdminDashboardScreenViewProps
): JSX.Element {
  return (
    <Show
      when={props.denial}
      fallback={<AdminDashboardMenu administration={props} />}
    >
      {(denial) => <AdminDenial denial={denial()} />}
    </Show>
  );
}
