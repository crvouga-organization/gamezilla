import type { SyntheticUserReplayResult } from '@product/synthetic-population-shared/population-views';
import { plural } from '@lingui/core/macro';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import type { Schema } from '@platform/ui-records-client/register';
import { Register } from '@platform/ui-records-client/register';
import {
  Action,
  useOperation,
} from '@platform/ui-semantic-client/semantic-action';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import {
  Narrative,
  Phrase,
} from '@platform/ui-semantic-client/semantic-content';
import { Page } from '@platform/ui-semantic-client/semantic-page';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import type { DenialView } from '@platform/ui-semantic-client/semantic-state';
import { Status } from '@platform/ui-semantic-client/semantic-status';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { SyntheticPopulationDenial } from './synthetic-population-denial';
import { syntheticUserCrumbs } from './synthetic-population-frame';
import type { SyntheticUserName } from './synthetic-user-events-screen-view';
import {
  shortId,
  useActivityLabel,
  useInstantLabel,
} from './synthetic-user-labels';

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
            label={t`Inputs not recorded`}
            meaning="neutral"
          />
        }
      >
        {(result) => (
          <Status
            subject="participant"
            label={result().matches ? t`Choice reproduced` : t`Choice changed`}
            meaning={result().matches ? 'success' : 'warning'}
          />
        )}
      </Show>
    </Section>
  );
}

function useChoiceLabel(): (decision: ReplayedDecision) => string {
  const { t } = useLingui();
  const activity = useActivityLabel();
  return (decision) => {
    const selected = decision.result?.selected;
    if (selected === undefined) return t`Could not be replayed`;
    const doing = activity(selected.activity);
    const target = selected.targetControlId;
    return target === null ? doing : `${doing} · ${target}`;
  };
}

function useDecisionColumns(): () => Schema<ReplayedDecision> {
  const { t } = useLingui();
  const instant = useInstantLabel();
  const choice = useChoiceLabel();
  return () => [
    {
      key: 'when',
      label: t`Recorded`,
      meaning: 'identity',
      sortValue: (decision) => Date.parse(decision.createdAt),
      describe: (decision) => instant(decision.createdAt),
    },
    {
      key: 'outcome',
      label: t`Outcome`,
      meaning: 'status',
      describe: (decision) => <OutcomeBadge decision={decision} />,
    },
    {
      key: 'choice',
      label: t`The policy now chooses`,
      meaning: 'description',
      describe: (decision) => choice(decision),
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
        <Phrase purpose="identifier">{shortId(decision.eventId)}</Phrase>
      ),
    },
  ];
}

function DecisionBrief(props: { decision: ReplayedDecision }): JSX.Element {
  const { t } = useLingui();
  const instant = useInstantLabel();
  const choice = useChoiceLabel();
  const origin = () => {
    const version = props.decision.version ?? t`unknown`;
    const event = shortId(props.decision.eventId);
    return t`Version ${version} · event ${event}`;
  };
  return (
    <Section purpose="details">
      <Section purpose="attributes">
        <Narrative purpose="item">
          {instant(props.decision.createdAt)}
        </Narrative>
        <OutcomeBadge decision={props.decision} />
      </Section>
      <Narrative purpose="description">
        <Show when={props.decision.result} fallback={choice(props.decision)}>
          <Trans>Now chooses: {choice(props.decision)}</Trans>
        </Show>
      </Narrative>
      <Narrative purpose="description">{origin()}</Narrative>
    </Section>
  );
}

function useVerdict(): (result: SyntheticUserReplayResult) => string {
  const { t } = useLingui();
  const checkedVerdict = (changed: number, checked: number) =>
    changed === 0
      ? plural(checked, {
          one: 'The current Decision Policy makes the same choice in the one recorded decision it checked.',
          other:
            'The current Decision Policy makes the same choice in all # recorded decisions it checked.',
        })
      : plural(checked, {
          one: 'The current Decision Policy makes a different choice in the one recorded decision it checked.',
          other: `The current Decision Policy makes a different choice in ${changed} of the # recorded decisions it checked.`,
        });
  return (result) => {
    const examined = result.examined;
    const checked = result.reproduced + result.changed;
    if (examined === 0)
      return t`This Synthetic User has no recorded decisions.`;
    if (checked === 0)
      return t`None of the ${examined} recorded decisions could be checked: their inputs were not recorded.`;
    const unchecked = plural(result.unavailable, {
      one: '# more could not be checked: its inputs were not recorded.',
      other: '# more could not be checked: their inputs were not recorded.',
    });
    const verdict = checkedVerdict(result.changed, checked);
    return result.unavailable === 0 ? verdict : `${verdict} ${unchecked}`;
  };
}

type ReplayPolicyProps = Pick<
  SyntheticUserReplayScreenViewProps,
  'result' | 'onReplay'
>;

function ReplayPolicySection(props: ReplayPolicyProps): JSX.Element {
  const { t } = useLingui();
  const verdict = useVerdict();
  const action = useOperation({
    labels: {
      idle: t`Replay decisions`,
      error: t`Couldn't replay decisions`,
    },
    operation: () => props.onReplay(),
  });
  return (
    <>
      <Show when={props.result}>
        {(result) => (
          <Narrative
            purpose="annotation"
            meaning={result().changed > 0 ? 'warning' : undefined}
            testId="synthetic-population-replay-verdict"
          >
            {verdict(result())}
          </Narrative>
        )}
      </Show>
      <Collection
        scope="topic"
        note={
          <Trans>
            Replaying shows whether the current Decision Policy makes each
            recorded choice again. It replays recorded choices and random
            inputs; application timing and external services are not replayed.
          </Trans>
        }
      >
        <Entry
          behavior="read"
          title={<Trans>Decision Policy replay</Trans>}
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
    </>
  );
}

function useDecisionCount(): (result: SyntheticUserReplayResult) => string {
  const { t } = useLingui();
  return (result) => {
    const shown = result.decisions.length;
    const examined = result.examined;
    const tally = [
      [result.changed, t`${result.changed} changed`],
      [result.reproduced, t`${result.reproduced} reproduced`],
      [result.unavailable, t`${result.unavailable} not checked`],
    ] as const;
    const parts = tally.filter(([count]) => count > 0).map(([, part]) => part);
    const total =
      shown < examined
        ? t`The latest ${shown} of ${examined} decisions`
        : plural(examined, { one: '# decision', other: '# decisions' });
    return parts.length === 0 ? total : `${total}: ${parts.join(', ')}`;
  };
}

function ReplayedDecisionsTable(props: {
  result: SyntheticUserReplayResult;
}): JSX.Element {
  const { t } = useLingui();
  const columns = useDecisionColumns();
  const count = useDecisionCount();
  return (
    <Register
      label={t`Replayed decisions`}
      count={props.result.examined === 0 ? undefined : count(props.result)}
      schema={columns()}
      records={props.result.decisions}
      identify={(decision) => decision.eventId}
      order={{ key: 'when', direction: 'descending' }}
      brief={(decision) => <DecisionBrief decision={decision} />}
      read={{ state: 'ready' }}
      empty={{
        title: t`No recorded decisions`,
        body: t`Decisions appear once this Synthetic User makes choices.`,
      }}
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
        <Show when={props.population.result}>
          {(result) => <ReplayedDecisionsTable result={result()} />}
        </Show>
      </Section>
    </Page>
  );
}

/**
 * `/admin/observatory/synthetic-users/:id/replay`, presentational: replays
 * one Synthetic User's recorded decisions with the current Decision Policy.
 * Before the first replay it says what replaying shows, beside the button
 * (which shows progress; a failure is a toast with a retry). After one it
 * answers first, in a sentence: whether the policy still makes the recorded
 * choices and how many could not be checked, so a success needs no toast.
 * Under it each decision, newest first: how it came out, what the policy
 * now chooses, its version and event; the count says when only the latest
 * are shown. Its denied state replaces it. `SyntheticUserReplayScreen`
 * wires it.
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
