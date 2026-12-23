import type { SyntheticUserDetail } from '@product/synthetic-population-shared/population-views';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';

import { useEventTime } from '@platform/ui-semantic-client/semantic-status';
import type { JSX } from '@solidjs/web';
import { useActivityLabel, useMomentLabel } from './synthetic-user-labels';

function SessionEntries(props: { user: SyntheticUserDetail }): JSX.Element {
  const { t } = useLingui();
  const moment = useMomentLabel();
  const since = useEventTime(() =>
    new Date(props.user.checkpoint?.startedAtMs ?? 0).toISOString()
  );
  return (
    <>
      <Entry
        behavior="read"
        title={<Trans>Session started</Trans>}
        description={props.user.checkpoint === null ? undefined : since()}
        value={
          props.user.checkpoint === null
            ? t`Not started`
            : moment(props.user.checkpoint.startedAtMs)
        }
        valueKind="details"
      />
      <Entry
        behavior="read"
        title={<Trans>Last successful action</Trans>}
        description={props.user.last_action ?? t`None`}
      />
      <Entry
        behavior="read"
        title={<Trans>Current route</Trans>}
        description={props.user.checkpoint?.route ?? t`None`}
      />
    </>
  );
}

/**
 * What a Synthetic User is doing now, read before anything is done to it:
 * whether it is paused, its activity, its recent failure (marked when there
 * is one), then when its session started, how its last action went and
 * where it is.
 */
export function SyntheticUserStatus(props: {
  user: SyntheticUserDetail;
}): JSX.Element {
  const { t } = useLingui();
  const activity = useActivityLabel();
  return (
    <Collection scope="topic" title={<Trans>Status</Trans>}>
      <Entry
        behavior="read"
        title={<Trans>Synthetic Population state</Trans>}
        value={props.user.paused ? t`Paused` : t`Available`}
        dataSet={{ testid: 'synthetic-population-availability' }}
      />
      <Entry
        behavior="read"
        title={<Trans>Activity</Trans>}
        value={activity(props.user.activity)}
        valueKind="details"
      />
      <Entry
        behavior="read"
        title={<Trans>Recent failure</Trans>}
        description={props.user.last_error ?? t`None`}
        consequence={props.user.last_error === null ? undefined : 'destructive'}
        dataSet={{ testid: 'synthetic-user-recent-failure' }}
      />
      <SessionEntries user={props.user} />
    </Collection>
  );
}

/**
 * The records behind a Synthetic User, for diagnosing it: its ids, the
 * worker that runs it and the lease it holds. Each id reads in full under
 * its name.
 */
export function SyntheticUserDiagnostics(props: {
  user: SyntheticUserDetail;
}): JSX.Element {
  const { t } = useLingui();
  const moment = useMomentLabel();
  const leaseLabel = () => {
    if (props.user.lease_until === null) return t`Released`;
    const until = moment(props.user.lease_until);
    return t`Until ${until}`;
  };
  return (
    <Collection scope="topic" title={<Trans>Diagnostics</Trans>}>
      <Entry
        behavior="read"
        title={<Trans>User ID</Trans>}
        description={props.user.id}
      />
      <Entry
        behavior="read"
        title={<Trans>Account ID</Trans>}
        description={props.user.account_id ?? t`Not registered`}
      />
      <Entry
        behavior="read"
        title={<Trans>Active space</Trans>}
        description={props.user.checkpoint?.spaceId ?? t`None`}
      />
      <Entry
        behavior="read"
        title={<Trans>Active match</Trans>}
        description={props.user.checkpoint?.matchId ?? t`None`}
      />
      <Entry
        behavior="read"
        title={<Trans>Synthetic Population Worker</Trans>}
        description={props.user.worker_id ?? t`Unassigned`}
      />
      <Entry
        behavior="read"
        title={<Trans>Worker Lease</Trans>}
        value={leaseLabel()}
        valueKind="details"
      />
      <Entry
        behavior="read"
        title={<Trans>Ownership generation</Trans>}
        value={String(props.user.generation)}
      />
      <Entry
        behavior="read"
        title={<Trans>Application version</Trans>}
        value={props.user.application_version ?? t`Not started`}
        valueKind="details"
      />
    </Collection>
  );
}
