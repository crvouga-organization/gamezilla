import { ADMINISTRATION_PATH } from '@product/observatory-shared/observatory-routes';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import { Page } from '@platform/ui-semantic-client/semantic-page';
import type { DenialView } from '@platform/ui-semantic-client/semantic-state';
import { Subject } from '@platform/ui-semantic-client/semantic-state';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { type OnlineNowGlance, useOnlineNowSummary } from './live-labels';
import { ObservatoryDenial } from './observatory-denial';

export type UserObservatoryScreenViewProps = {
  /** Set when the person may not open the User Observatory; replaces the screen. */
  readonly denial?: DenialView | undefined;
  /** Who is online now, counted; the Online now row leads with it. */
  readonly online: OnlineNowGlance;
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
  const summary = useOnlineNowSummary();
  return (
    <Page
      purpose="settings"
      route="user-observatory"
      trail={[
        { name: <Trans>Administration</Trans>, href: ADMINISTRATION_PATH },
        { name: <Trans>User Observatory</Trans> },
      ]}
    >
      <Collection scope="topic">
        <Entry
          behavior="open"
          identity={<Subject subject="stats" />}
          title={t`Online now`}
          description={summary.glance(props.administration.online)}
          run={() => props.administration.onOpenOnlineNow()}
          dataSet={{ testid: 'observatory-online-now' }}
        />
        <Show when={props.administration.canOpenSyntheticUsers}>
          <Entry
            behavior="open"
            identity={<Subject subject="automation" />}
            title={t`Synthetic Population`}
            description={t`Synthetic Users, workers, events and the desired population`}
            run={() => props.administration.onOpenSyntheticUsers()}
            dataSet={{ testid: 'observatory-synthetic-users' }}
          />
        </Show>
      </Collection>
    </Page>
  );
}

/**
 * `/admin/observatory`, presentational: the User Observatory's hub. Its
 * Online now row answers before it is opened: how many are online now, how
 * many of each kind and how many playing or looking for an opponent (or
 * that the count is on its way, or could not be read). It links onward to
 * Online now (whoever is using the app, as a table, each opening a live
 * view) and, for those who may, to the Synthetic Population panel. Its
 * denied state replaces it. `UserObservatoryScreen` wires it.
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
