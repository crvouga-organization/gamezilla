import type { Inspection } from '@libs/synthetic-population-shared-ts/inspection';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import {
  Action,
  useOperation,
} from '@pkgs/ui-semantic-client-ts/semantic-action';
import {
  Collection,
  Entry,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { Diagnostic } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';

import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import { useMomentLabel } from './synthetic-user-labels';

function InspectionDetails(props: { view: Inspection }): JSX.Element {
  const moment = useMomentLabel();
  return (
    <>
      <For each={props.view.controls}>
        {(item) => (
          <Entry
            behavior="read"
            title={item.name || item.testId}
            description={item.role}
          />
        )}
      </For>
      <For each={props.view.actions}>
        {(action) => (
          <Entry
            behavior="read"
            title={action.action}
            description={moment(action.atMs)}
            value={action.outcome}
          />
        )}
      </For>
      <Section purpose="inspector">
        <Diagnostic context="evidence" testId="synthetic-population-dom">
          {props.view.html}
        </Diagnostic>
      </Section>
    </>
  );
}

/**
 * The in-process UI inspector: a request for a live DOM capture and, once
 * one is current, its route, controls, recent actions and sanitized markup.
 */
export function SyntheticUserDom(props: {
  snapshot: Inspection | null;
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
    <Collection
      scope="topic"
      title={<Trans>In-process UI inspector</Trans>}
      summary={
        <Trans>
          This is a sanitized DOM snapshot of the selected application instance.
          It is not a screenshot.
        </Trans>
      }
    >
      <Entry
        behavior="read"
        title={<Trans>Live DOM</Trans>}
        description={
          props.snapshot === null
            ? t`Not captured for this session yet`
            : props.snapshot.route
        }
        control={
          <Action
            scope="item"
            purpose="alternative"
            operation={inspect}
            dataSet={{ testid: 'synthetic-population-inspect' }}
          />
        }
      />
      <Show when={props.snapshot} keyed>
        {(view) => <InspectionDetails view={view} />}
      </Show>
    </Collection>
  );
}
