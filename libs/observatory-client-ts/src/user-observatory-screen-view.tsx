import { ADMINISTRATION_PATH } from '@libs/observatory-shared-ts/observatory-routes';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import {
  Collection,
  Entry,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { Page } from '@pkgs/ui-semantic-client-ts/semantic-page';
import type { DenialView } from '@pkgs/ui-semantic-client-ts/semantic-state';
import { Subject } from '@pkgs/ui-semantic-client-ts/semantic-state';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { ObservatoryDenial } from './observatory-denial';

export type UserObservatoryScreenViewProps = {
  /** Set when the person may not open the User Observatory; replaces the screen. */
  readonly denial?: DenialView | undefined;
  /** Opens Online now: everyone using the app, as a table. */
  readonly onOpenOnlineNow: () => void;
  /** Offers the Synthetic Population panel, the Synthetic Users' own part. */
  readonly canOpenSyntheticUsers: boolean;
  readonly onOpenSyntheticUsers: () => void;
};

function UserObservatoryLinks(props: {
  readonly administration: UserObservatoryScreenViewProps;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Page
      purpose="settings"
      route="user-observatory"
      trail={[
        { name: <Trans>Administration</Trans>, href: ADMINISTRATION_PATH },
        { name: <Trans>User Observatory</Trans> },
      ]}
    >
      <Collection scope="topic" title={<Trans>Using the app</Trans>}>
        <Entry
          behavior="open"
          identity={<Subject subject="stats" />}
          title={t`Online now`}
          description={t`Everyone using the app now, people and Synthetic Users, and watching them live`}
          run={() => props.administration.onOpenOnlineNow()}
          dataSet={{ testid: 'observatory-online-now' }}
        />
      </Collection>
      <Show when={props.administration.canOpenSyntheticUsers}>
        <Collection scope="topic" title={<Trans>Synthetic Population</Trans>}>
          <Entry
            behavior="open"
            identity={<Subject subject="automation" />}
            title={t`Synthetic Population`}
            description={t`The Synthetic Users, their workers, events and the desired synthetic population`}
            run={() => props.administration.onOpenSyntheticUsers()}
            dataSet={{ testid: 'observatory-synthetic-users' }}
          />
        </Collection>
      </Show>
    </Page>
  );
}

/**
 * `/admin/observatory`, presentational: the User Observatory's hub. It
 * only links onward: to Online now (whoever is using the app, as a table,
 * each opening a live view) and, for those who may, to the Synthetic
 * Population panel. Its denied state replaces it.
 * `UserObservatoryScreen` wires it.
 */
export function UserObservatoryScreenView(
  props: UserObservatoryScreenViewProps
): JSX.Element {
  return (
    <Show
      when={props.denial}
      fallback={<UserObservatoryLinks administration={props} />}
    >
      {(denial) => <ObservatoryDenial denial={denial()} />}
    </Show>
  );
}
