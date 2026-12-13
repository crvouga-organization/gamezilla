import type { SyntheticUserReplayResult } from '@libs/synthetic-population-shared-ts/population-views';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import type { Schema } from '@pkgs/ui-records-client-ts/register';
import { Register } from '@pkgs/ui-records-client-ts/register';
import {
  Action,
  useOperation,
} from '@pkgs/ui-semantic-client-ts/semantic-action';
import {
  Collection,
  Entry,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { Phrase } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Page } from '@pkgs/ui-semantic-client-ts/semantic-page';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { DenialView } from '@pkgs/ui-semantic-client-ts/semantic-state';
import { Status } from '@pkgs/ui-semantic-client-ts/semantic-status';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { SyntheticPopulationDenial } from './synthetic-population-denial';
import { syntheticUserCrumbs } from './synthetic-population-frame';
import type { SyntheticUserName } from './synthetic-user-events-screen-view';
import { useMomentLabel } from './synthetic-user-labels';

type ReplayedDecision = SyntheticUserReplayResult['decisions'][number];

export type SyntheticUserReplayScreenViewProps = {
  /** Set when the person may not replay decisions; replaces the screen. */
  readonly denial?: DenialView | undefined;
  /** Whose decisions, once read; names the way back to its control panel. */
  readonly user: SyntheticUserName | undefined;
  /** The last replay's outcome, or null before the first replay. */
  readonly result: SyntheticUserReplayResult | null;
  /** Runs a replay; its button shows progress and a toast says if it failed. */
  readonly onReplay: () => Promise<void>;
};

function OutcomeBadge(props: { decision: ReplayedDecision }): JSX.Element {
  const { t } = useLingui();
  const outcome = () => props.decision.result;
  return (
    <Section purpose="indicator">
      <Show
        when={outcome()}
        fallback={
          <Status
            subject="participant"
            label={t`Inputs unavailable`}
            meaning="neutral"
          />
        }
      >
        {(result) => (
          <Status
            subject="participant"
            label={result().matches ? t`Choice reproduced` : t`Policy changed`}
            meaning={result().matches ? 'success' : 'warning'}
          />
        )}
      </Show>
    </Section>
  );
}

function useDecisionColumns(): () => Schema<ReplayedDecision> {
  const { t } = useLingui();
  const moment = useMomentLabel();
  return () => [
    {
      key: 'when',
      label: t`Recorded`,
      meaning: 'identity',
      sortValue: (decision) => Date.parse(decision.createdAt),
      describe: (decision) => moment(decision.createdAt),
    },
    {
      key: 'outcome',
      label: t`Outcome`,
      meaning: 'status',
      describe: (decision) => <OutcomeBadge decision={decision} />,
    },
    {
      key: 'version',
      label: t`Version`,
      meaning: 'description',
      describe: (decision) => decision.version ?? t`Unknown`,
    },
    {
      key: 'event',
      label: t`Event`,
      meaning: 'description',
      describe: (decision) => (
        <Phrase purpose="identifier">{decision.eventId}</Phrase>
      ),
    },
  ];
}

type ReplayPolicyProps = Pick<
  SyntheticUserReplayScreenViewProps,
  'result' | 'onReplay'
>;

function ReplayPolicySection(props: ReplayPolicyProps): JSX.Element {
  const { t } = useLingui();
  const action = useOperation({
    labels: {
      idle: t`Replay decisions`,
      error: t`Couldn't replay decisions`,
    },
    operation: () => props.onReplay(),
  });
  return (
    <Collection
      scope="topic"
      title={<Trans>Decision Policy replay</Trans>}
      note={
        <Trans>
          Replays recorded choices and random inputs. Application timing and
          external services are not replayed.
        </Trans>
      }
    >
      <Entry
        behavior="read"
        title={<Trans>Recorded decisions</Trans>}
        description={
          props.result === null
            ? t`Not replayed yet`
            : t`Replayed with the current Decision Policy`
        }
        control={
          <Action
            scope="item"
            purpose="alternative"
            operation={action}
            dataSet={{ testid: 'synthetic-population-replay' }}
          />
        }
      />
    </Collection>
  );
}

function ReplayedDecisionsTable(
  props: Pick<SyntheticUserReplayScreenViewProps, 'result'>
): JSX.Element {
  const { t } = useLingui();
  const columns = useDecisionColumns();
  return (
    <Register
      label={t`Replayed decisions`}
      schema={columns()}
      records={props.result?.decisions ?? []}
      identify={(decision) => decision.eventId}
      order={{ key: 'when', direction: 'descending' }}
      read={{ state: 'ready' }}
      empty={
        props.result === null
          ? {
              title: t`Not replayed yet`,
              body: t`Replay decisions to see whether each recorded choice is made again.`,
            }
          : {
              title: t`No recorded decisions`,
              body: t`Decisions appear once this Synthetic User makes choices.`,
            }
      }
      testId="synthetic-population-replayed"
    />
  );
}

function ReplayScreen(props: {
  readonly population: SyntheticUserReplayScreenViewProps;
}): JSX.Element {
  return (
    <Page
      purpose="history"
      route="synthetic-user-replay"
      trail={syntheticUserCrumbs(props.population.user, {
        name: <Trans>Decision replay</Trans>,
      })}
    >
      <Section purpose="directory">
        <ReplayPolicySection
          result={props.population.result}
          onReplay={props.population.onReplay}
        />
        <ReplayedDecisionsTable result={props.population.result} />
      </Section>
    </Page>
  );
}

/**
 * `/admin/observatory/synthetic-users/:id/replay`, presentational: replays
 * one Synthetic User's recorded decisions with the current Decision Policy
 * (the button shows progress; a failure is a toast with a retry) and lists
 * whether each choice was reproduced, so a success needs no toast; before the
 * first replay the table says so. Its
 * denied state replaces it. `SyntheticUserReplayScreen` wires it.
 */
export function SyntheticUserReplayScreenView(
  props: SyntheticUserReplayScreenViewProps
): JSX.Element {
  return (
    <Show when={props.denial} fallback={<ReplayScreen population={props} />}>
      {(denial) => <SyntheticPopulationDenial denial={denial()} />}
    </Show>
  );
}
