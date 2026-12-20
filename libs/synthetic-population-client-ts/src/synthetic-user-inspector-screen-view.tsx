import type { Inspection } from '@libs/synthetic-population-shared-ts/inspection';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Page } from '@pkgs/ui-semantic-client-ts/semantic-page';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { DenialView } from '@pkgs/ui-semantic-client-ts/semantic-state';
import { Failure } from '@pkgs/ui-semantic-client-ts/semantic-state';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { SyntheticPopulationDenial } from './synthetic-population-denial';
import {
  syntheticUserCrumbs,
  useRefreshAction,
} from './synthetic-population-frame';
import { SyntheticUserDom } from './synthetic-user-dom';
import type { SyntheticUserName } from './synthetic-user-events-screen-view';

export type SyntheticUserInspectorScreenViewProps = {
  /** Set when the person may not inspect Synthetic Users; replaces the screen. */
  readonly denial?: DenialView | undefined;
  /** Whose app, once read; names the way back to its control panel. */
  readonly user: SyntheticUserName | undefined;
  /** The live DOM capture for its current session, if one is current. */
  readonly snapshot: Inspection | null;
  /** When a capture was last asked for, if one was. */
  readonly requestedAt?: string | null | undefined;
  readonly loading: boolean;
  /** The last read failed; its retry reads again. */
  readonly failed: boolean;
  readonly onRefresh: () => void;
  /** Requests a new capture; its button shows progress, a toast the outcome. */
  readonly onInspect: () => Promise<void>;
};

function InspectorScreen(props: {
  readonly population: SyntheticUserInspectorScreenViewProps;
}): JSX.Element {
  const refresh = useRefreshAction(props.population);
  return (
    <Page
      purpose="profile"
      route="synthetic-user-inspector"
      trail={syntheticUserCrumbs(props.population.user, {
        name: <Trans>UI inspector</Trans>,
      })}
      actions={refresh()}
    >
      <Section purpose="directory">
        <Show when={props.population.failed}>
          <Show
            when={props.population.user === undefined}
            fallback={
              <Failure
                scope="section"
                title={<Trans>The UI inspector is not updating.</Trans>}
                body={
                  <Trans>
                    What is shown may be out of date. Check your connection and
                    try again.
                  </Trans>
                }
                retry={{ onClick: () => props.population.onRefresh() }}
              />
            }
          >
            <Failure
              scope="section"
              title={<Trans>Synthetic User could not be loaded.</Trans>}
              body={<Trans>Check your connection and try again.</Trans>}
              retry={{ onClick: () => props.population.onRefresh() }}
            />
          </Show>
        </Show>
        <SyntheticUserDom
          snapshot={props.population.snapshot}
          requestedAt={props.population.requestedAt ?? null}
          known={props.population.user !== undefined}
          inspect={() => props.population.onInspect()}
        />
      </Section>
    </Page>
  );
}

/**
 * `/admin/observatory/synthetic-users/:id/inspector`, presentational: one
 * Synthetic User's in-process UI inspector. It leads with how old the
 * capture is, and whether a newer one has been asked for, beside the
 * request for one; then, once a capture is current, where the Synthetic
 * User is, what it just did (newest first), what it can press, and the
 * sanitized markup last. A failed first read offers a retry; a later one
 * keeps the capture and says it may be out of date; its denied state
 * replaces it. `SyntheticUserInspectorScreen` wires it.
 */
export function SyntheticUserInspectorScreenView(
  props: SyntheticUserInspectorScreenViewProps
): JSX.Element {
  return (
    <Show when={props.denial} fallback={<InspectorScreen population={props} />}>
      {(denial) => <SyntheticPopulationDenial denial={denial()} />}
    </Show>
  );
}
