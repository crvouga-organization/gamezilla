import type { Inspection } from '@product/synthetic-population-shared/inspection';
import { plural } from '@lingui/core/macro';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  Action,
  useOperation,
} from '@platform/ui-semantic-client/semantic-action';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import { Diagnostic } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';

import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import { Since, useInstantLabel } from './synthetic-user-labels';

type InspectedAction = Inspection['actions'][number];

function useOutcomeLabel(): (outcome: InspectedAction['outcome']) => string {
  const { t } = useLingui();
  return (outcome) =>
    ({
      started: t`Started`,
      completed: t`Completed`,
      failed: t`Failed`,
    })[outcome];
}

function CapturedPlace(props: { view: Inspection }): JSX.Element {
  const { t } = useLingui();
  return (
    <Collection scope="topic" title={<Trans>Where it is</Trans>}>
      <Entry
        behavior="read"
        title={<Trans>Route</Trans>}
        description={props.view.route}
      />
      <Entry
        behavior="read"
        title={<Trans>Behavior state</Trans>}
        description={props.view.state}
      />
      <Entry
        behavior="read"
        title={<Trans>What it can do next</Trans>}
        description={
          props.view.transitions.length === 0
            ? t`Nothing from this state`
            : props.view.transitions.join(', ')
        }
      />
    </Collection>
  );
}

function CapturedActions(props: { view: Inspection }): JSX.Element {
  const instant = useInstantLabel();
  const outcome = useOutcomeLabel();
  const newestFirst = () =>
    props.view.actions.toSorted((a, b) => b.atMs - a.atMs);
  return (
    <Collection
      scope="topic"
      title={<Trans>What it just did</Trans>}
      summary={<Trans>Its latest UI actions, newest first.</Trans>}
    >
      <For
        each={newestFirst()}
        fallback={
          <Entry
            behavior="read"
            title={<Trans>No actions in this capture</Trans>}
          />
        }
      >
        {(action) => (
          <Entry
            behavior="read"
            title={action.action}
            description={instant(action.atMs)}
            value={outcome(action.outcome)}
            consequence={
              action.outcome === 'failed' ? 'destructive' : undefined
            }
          />
        )}
      </For>
    </Collection>
  );
}

function CapturedControls(props: { view: Inspection }): JSX.Element {
  const count = () =>
    plural(props.view.controls.length, {
      one: '# control it could press when captured.',
      other: '# controls it could press when captured.',
    });
  return (
    <Collection
      scope="topic"
      title={<Trans>What it can press</Trans>}
      summary={count()}
    >
      <For each={props.view.controls}>
        {(item) => (
          <Entry
            behavior="read"
            title={item.name || item.testId}
            description={
              item.name === '' ? item.role : `${item.role} · ${item.testId}`
            }
          />
        )}
      </For>
    </Collection>
  );
}

function CapturedMarkup(props: { view: Inspection }): JSX.Element {
  return (
    <Collection
      scope="topic"
      title={<Trans>Markup</Trans>}
      summary={
        <Trans>
          The sanitized DOM of its app when captured. It is not a screenshot.
        </Trans>
      }
    >
      <Section purpose="inspector">
        <Diagnostic context="evidence" testId="synthetic-population-dom">
          {props.view.html}
        </Diagnostic>
      </Section>
    </Collection>
  );
}

function isWaiting(
  snapshot: Inspection | null,
  requestedAt: string | null
): boolean {
  return (
    requestedAt !== null &&
    (snapshot === null || Date.parse(requestedAt) > snapshot.capturedAtMs)
  );
}

function CaptureAge(props: {
  snapshot: Inspection | null;
  known: boolean;
}): JSX.Element {
  return (
    <Show
      when={props.snapshot}
      fallback={
        <Show
          when={props.known}
          fallback={<Trans>Not known until the Synthetic User is read.</Trans>}
        >
          <Trans>Not captured for this session yet.</Trans>
        </Show>
      }
    >
      {(view) => (
        <Trans>
          Captured <Since at={view().capturedAtMs} />.
        </Trans>
      )}
    </Show>
  );
}

function CaptureRequested(props: { requestedAt: string }): JSX.Element {
  return (
    <Entry
      behavior="read"
      title={<Trans>New capture requested</Trans>}
      description={
        <Trans>
          Asked for <Since at={props.requestedAt} />. It shows here when the
          Synthetic User's app answers.
        </Trans>
      }
      dataSet={{ testid: 'synthetic-population-capture-requested' }}
    />
  );
}

/**
 * The in-process UI inspector, most telling first: how old the capture is
 * beside the request for one (and, under it, a newer request still on its
 * way), then
 * where the Synthetic User is, what it just did, what it can press, and the
 * sanitized markup last.
 */
export function SyntheticUserDom(props: {
  snapshot: Inspection | null;
  /** When a capture was last asked for, if one was. */
  requestedAt: string | null;
  /** The Synthetic User has been read, so "no capture" is a fact. */
  known: boolean;
  inspect: () => Promise<void>;
}): JSX.Element {
  const { t } = useLingui();
  const inspect = useOperation({
    labels: {
      idle: t`Capture live DOM`,
      success: t`Capture requested`,
      error: t`Couldn't request a capture`,
    },
    operation: () => props.inspect(),
  });
  return (
    <>
      <Collection scope="topic">
        <Entry
          behavior="read"
          title={<Trans>Live capture</Trans>}
          description={
            <CaptureAge snapshot={props.snapshot} known={props.known} />
          }
          control={
            <Action
              scope="item"
              purpose="alternative"
              operation={inspect}
              dataSet={{ testid: 'synthetic-population-inspect' }}
            />
          }
          dataSet={{ testid: 'synthetic-population-capture' }}
        />
        <Show
          when={
            isWaiting(props.snapshot, props.requestedAt) && props.requestedAt
          }
        >
          {(requestedAt) => <CaptureRequested requestedAt={requestedAt()} />}
        </Show>
      </Collection>
      <Show when={props.snapshot} keyed>
        {(view) => (
          <>
            <CapturedPlace view={view} />
            <CapturedActions view={view} />
            <CapturedControls view={view} />
            <CapturedMarkup view={view} />
          </>
        )}
      </Show>
    </>
  );
}
