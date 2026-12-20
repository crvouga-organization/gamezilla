import type { SyntheticPopulationOverview } from '@libs/synthetic-population-shared-ts/population-views';
import { plural } from '@lingui/core/macro';
import { numberFormat } from '@pkgs/intl-format-client-ts/intl-format';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import type { Detail, Schema } from '@pkgs/ui-records-client-ts/register';
import { Register, retrieval } from '@pkgs/ui-records-client-ts/register';
import {
  Narrative,
  Phrase,
} from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Page } from '@pkgs/ui-semantic-client-ts/semantic-page';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { DenialView } from '@pkgs/ui-semantic-client-ts/semantic-state';
import { Status } from '@pkgs/ui-semantic-client-ts/semantic-status';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { SyntheticPopulationDenial } from './synthetic-population-denial';
import { panelCrumbs, useRefreshAction } from './synthetic-population-frame';
import { useFreshness } from './synthetic-population-summary';
import { Since, shortId, useDurationLabel } from './synthetic-user-labels';

export type WorkerHealth = 'ready' | 'draining' | 'unreachable';

export type WorkerRow = {
  readonly id: string;
  readonly health: WorkerHealth;
  readonly version: string;
  readonly heartbeatAt: string;
  readonly active: number;
  readonly available: number;
  readonly memoryBytes: number | null;
  readonly cpuMilliseconds: number | null;
  readonly leaseFailures: number;
};

const HEALTH_URGENCY: Readonly<Record<WorkerHealth, number>> = {
  unreachable: 0,
  draining: 1,
  ready: 2,
};

export function workerRows(
  overview: SyntheticPopulationOverview
): readonly WorkerRow[] {
  return overview.workers.map((worker) => {
    const active =
      overview.workerAssignments.find((row) => row.worker_id === worker.id)
        ?.count ?? 0;
    const capacity = Math.min(
      worker.capacity,
      overview.config.capacityPerWorker
    );
    const fresh =
      Date.parse(worker.heartbeat_at) + overview.config.leaseMs >
      overview.observedAtMs;
    return {
      id: worker.id,
      health: worker.draining ? 'draining' : fresh ? 'ready' : 'unreachable',
      version: worker.application_version,
      heartbeatAt: worker.heartbeat_at,
      active,
      available: Math.max(0, capacity - active),
      memoryBytes: worker.memory_bytes,
      cpuMilliseconds: worker.cpu_milliseconds,
      leaseFailures: worker.lease_failures,
    };
  });
}

export type SyntheticPopulationWorkersScreenViewProps = {
  /** Set when the person may not open the panel; replaces the screen. */
  readonly denial?: DenialView | undefined;
  /** The overview last read; kept in view while the next read runs. */
  readonly overview: SyntheticPopulationOverview | undefined;
  readonly loading: boolean;
  readonly failed: boolean;
  readonly onRefresh: () => void;
};

function useHealthLabel(): (health: WorkerHealth) => string {
  const { t } = useLingui();
  return (health) =>
    ({ ready: t`Ready`, draining: t`Draining`, unreachable: t`Unreachable` })[
      health
    ];
}

function HealthBadge(props: { health: WorkerHealth }): JSX.Element {
  const label = useHealthLabel();
  return (
    <Section purpose="indicator">
      <Status
        subject="participant"
        label={label(props.health)}
        meaning={
          props.health === 'ready'
            ? 'success'
            : props.health === 'draining'
              ? 'warning'
              : 'destructive'
        }
      />
    </Section>
  );
}

function useLoadLabel(): (row: WorkerRow) => string {
  const { t } = useLingui();
  return (row) => {
    const active = row.active;
    const places = row.active + row.available;
    return t`${active} of ${places}`;
  };
}

function LeaseFailures(props: { row: WorkerRow }): JSX.Element {
  return (
    <Show when={props.row.leaseFailures > 0} fallback={<Trans>None</Trans>}>
      <Narrative purpose="detail" meaning="failure">
        {props.row.leaseFailures}
      </Narrative>
    </Show>
  );
}

function useIdentityWorkerColumns(): Schema<WorkerRow> {
  const { t } = useLingui();
  const load = useLoadLabel();
  return [
    {
      key: 'id',
      label: t`Worker`,
      meaning: 'identity',
      sortValue: (row) => row.id,
      describe: (row) => (
        <Phrase purpose="identifier">{shortId(row.id)}</Phrase>
      ),
    },
    {
      key: 'health',
      label: t`Health`,
      meaning: 'status',
      sortValue: (row) => HEALTH_URGENCY[row.health],
      describe: (row) => <HealthBadge health={row.health} />,
    },
    {
      key: 'active',
      label: t`Synthetic Users`,
      meaning: 'quantity',
      sortValue: (row) => row.active,
      describe: (row) => load(row),
    },
    {
      key: 'heartbeat',
      label: t`Last heartbeat`,
      meaning: 'moment',
      sortValue: (row) => Date.parse(row.heartbeatAt),
      describe: (row) => <Since at={row.heartbeatAt} />,
    },
  ];
}

function useMemoryLabel(): (row: WorkerRow) => string | undefined {
  const { i18n } = useLingui();
  return (row) =>
    row.memoryBytes === null
      ? undefined
      : `${numberFormat(i18n().locale).format(Math.ceil(row.memoryBytes / 1048576))} MiB`;
}

function useResourceWorkerColumns(): readonly Detail<WorkerRow>[] {
  const { t } = useLingui();
  const memory = useMemoryLabel();
  const duration = useDurationLabel();
  return [
    {
      key: 'lease-failures',
      label: t`Lease renewal failures`,
      meaning: 'quantity',
      sortValue: (row) => row.leaseFailures,
      describe: (row) => <LeaseFailures row={row} />,
    },
    {
      key: 'version',
      label: t`Version`,
      meaning: 'description',
      sortValue: (row) => row.version,
      describe: (row) => row.version,
    },
    {
      key: 'memory',
      label: t`Memory`,
      meaning: 'quantity',
      sortValue: (row) => row.memoryBytes ?? -1,
      describe: (row) => memory(row) ?? t`Not reported`,
    },
    {
      key: 'cpu',
      label: t`CPU time`,
      meaning: 'quantity',
      sortValue: (row) => row.cpuMilliseconds ?? -1,
      describe: (row) =>
        row.cpuMilliseconds === null
          ? t`Not reported`
          : duration(row.cpuMilliseconds),
    },
  ];
}

function useWorkerColumns(): () => Schema<WorkerRow> {
  const identity = useIdentityWorkerColumns();
  const resources = useResourceWorkerColumns();
  return () => [...identity, ...resources];
}

function WorkerResources(props: { row: WorkerRow }): JSX.Element {
  const { t } = useLingui();
  const memory = useMemoryLabel();
  const parts = () => {
    const version = props.row.version;
    return [t`Version ${version}`, memory(props.row)]
      .filter((part) => part !== undefined)
      .join(' · ');
  };
  return <Narrative purpose="description">{parts()}</Narrative>;
}

function LeaseFailureLine(props: { row: WorkerRow }): JSX.Element {
  return (
    <Show when={props.row.leaseFailures > 0}>
      <Narrative purpose="description" meaning="failure">
        {plural(props.row.leaseFailures, {
          one: '# lease renewal failure',
          other: '# lease renewal failures',
        })}
      </Narrative>
    </Show>
  );
}

function WorkerBrief(props: { row: WorkerRow }): JSX.Element {
  const { t } = useLingui();
  const load = useLoadLabel();
  const running = () => {
    const share = load(props.row);
    return t`${share} Synthetic Users`;
  };
  return (
    <Section purpose="details">
      <Section purpose="attributes">
        <Narrative purpose="item">
          <Phrase purpose="identifier">{shortId(props.row.id)}</Phrase>
        </Narrative>
        <HealthBadge health={props.row.health} />
      </Section>
      <Narrative purpose="description">
        {running()}
        {' · '}
        <Trans>
          heartbeat <Since at={props.row.heartbeatAt} />
        </Trans>
      </Narrative>
      <WorkerResources row={props.row} />
      <LeaseFailureLine row={props.row} />
    </Section>
  );
}

export function useHealthTally(): (rows: readonly WorkerRow[]) => string {
  const { t } = useLingui();
  const part = (health: WorkerHealth, count: number) =>
    ({
      unreachable: t`${count} unreachable`,
      draining: t`${count} draining`,
      ready: t`${count} ready`,
    })[health];
  return (rows) => {
    const total = plural(rows.length, { one: '# worker', other: '# workers' });
    const tally = (['unreachable', 'draining', 'ready'] as const)
      .map((health) => ({
        health,
        count: rows.filter((row) => row.health === health).length,
      }))
      .filter((entry) => entry.count > 0)
      .map((entry) => part(entry.health, entry.count));
    return rows.length === 0
      ? t`No workers are reporting`
      : `${total}: ${tally.join(', ')}`;
  };
}

function WorkersCapacity(props: {
  readonly overview: SyntheticPopulationOverview;
  readonly rows: readonly WorkerRow[];
  readonly stale: boolean;
}): JSX.Element {
  const { t } = useLingui();
  const freshness = useFreshness(
    () => props.overview.observedAtMs,
    () => props.stale
  );
  const ready = () => props.rows.filter((row) => row.health === 'ready');
  const room = () =>
    ready().reduce((sum, row) => sum + row.active + row.available, 0);
  const running = () => props.rows.reduce((sum, row) => sum + row.active, 0);
  const summary = () => {
    const active = running();
    const places = room();
    const limit = props.overview.config.capacityPerWorker;
    return t`${active} Synthetic Users running · ready workers can run ${places} (up to ${limit} each)`;
  };
  const shortfall = () => {
    const desired = props.overview.config.desired;
    const places = room();
    return desired > places
      ? t`The desired population of ${desired} does not fit: ready workers can run ${places}.`
      : undefined;
  };
  return (
    <>
      <Show when={props.rows.length > 0}>
        <Narrative purpose="annotation" testId="synthetic-population-capacity">
          {summary()}
          <Show when={freshness()}>{(label) => <> · {label()}</>}</Show>
        </Narrative>
      </Show>
      <Show when={shortfall()}>
        {(warning) => (
          <Narrative
            purpose="annotation"
            meaning="warning"
            testId="synthetic-population-capacity-shortfall"
          >
            {warning()}
          </Narrative>
        )}
      </Show>
    </>
  );
}

function useWorkersRead(population: SyntheticPopulationWorkersScreenViewProps) {
  const { t } = useLingui();
  return () =>
    retrieval({
      pending: population.loading,
      label: t`Reading Synthetic Population Workers…`,
      failure: population.failed
        ? {
            title:
              population.overview === undefined
                ? t`Synthetic Population Workers could not be loaded.`
                : t`Synthetic Population Workers are not updating.`,
            body:
              population.overview === undefined
                ? t`Check your connection and try again.`
                : t`This list may be out of date. Check your connection and try again.`,
            onRetry: () => population.onRefresh(),
          }
        : undefined,
    });
}

function WorkersTable(props: {
  readonly population: SyntheticPopulationWorkersScreenViewProps;
}): JSX.Element {
  const { t } = useLingui();
  const columns = useWorkerColumns();
  const refresh = useRefreshAction(props.population);
  const tally = useHealthTally();
  const read = useWorkersRead(props.population);
  const rows = () =>
    props.population.overview === undefined
      ? undefined
      : workerRows(props.population.overview);
  return (
    <Page
      purpose="directory"
      route="synthetic-population-workers"
      trail={panelCrumbs([{ name: <Trans>Workers</Trans> }])}
      actions={refresh()}
    >
      <Show when={props.population.overview}>
        {(overview) => (
          <WorkersCapacity
            overview={overview()}
            rows={rows() ?? []}
            stale={props.population.failed}
          />
        )}
      </Show>
      <Register
        label={t`Synthetic Population Workers`}
        count={rows()?.length ? tally(rows() ?? []) : undefined}
        schema={columns()}
        records={rows()}
        identify={(row) => row.id}
        order={{ key: 'health', direction: 'ascending' }}
        brief={(row) => <WorkerBrief row={row} />}
        read={read()}
        empty={{
          title: t`No Synthetic Population Workers`,
          body: t`No worker has reported a heartbeat, so no Synthetic User can run. Workers appear here once they report.`,
        }}
        testId="synthetic-population-worker"
      />
    </Page>
  );
}

/**
 * `/admin/observatory/synthetic-users/workers`, presentational: the
 * Synthetic Population Workers, the ones that need attention first
 * (unreachable, then draining, then ready). Above them one line says how
 * many Synthetic Users run, how many the ready workers can hold and how
 * fresh the reading is, with a warning when the desired population does not
 * fit. Each worker shows its health, load against its limit, heartbeat age,
 * lease renewal failures, version and resources; on a phone each is three
 * lines, and a fourth in the failure colour when its lease renewals failed.
 * Its loading, refreshing, failed (first read, or a later one that keeps
 * the rows and says they may be out of date), empty and denied states are
 * distinct. `SyntheticPopulationWorkersScreen` wires it.
 */
export function SyntheticPopulationWorkersScreenView(
  props: SyntheticPopulationWorkersScreenViewProps
): JSX.Element {
  return (
    <Show when={props.denial} fallback={<WorkersTable population={props} />}>
      {(denial) => <SyntheticPopulationDenial denial={denial()} />}
    </Show>
  );
}
