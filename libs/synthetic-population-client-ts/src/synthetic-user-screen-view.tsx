import type { Inspection } from '@libs/synthetic-population-shared-ts/inspection';
import type { SyntheticUserDetail } from '@libs/synthetic-population-shared-ts/population-views';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import {
  Collection,
  Entry,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import type { Ancestor } from '@pkgs/ui-semantic-client-ts/semantic-page';
import { Page } from '@pkgs/ui-semantic-client-ts/semantic-page';
import { Profile } from '@pkgs/ui-semantic-client-ts/semantic-profile';
import type { DenialView } from '@pkgs/ui-semantic-client-ts/semantic-state';
import { Failure, Loading } from '@pkgs/ui-semantic-client-ts/semantic-state';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { SyntheticPopulationDenial } from './synthetic-population-denial';
import { panelCrumbs, useRefreshAction } from './synthetic-population-frame';
import {
  type SyntheticUserCommand,
  SyntheticUserControls,
} from './synthetic-user-controls';
import {
  SyntheticUserDiagnostics,
  SyntheticUserStatus,
} from './synthetic-user-details';
import {
  SyntheticUserAvatar,
  SyntheticUserIdentity,
} from './synthetic-user-identity';
import { SyntheticUserPersona } from './synthetic-user-persona';
import { SyntheticUserStatechart } from './synthetic-user-statechart';

export type SyntheticUserDestination = 'events' | 'replay' | 'inspector';

export type SyntheticUserScreenViewProps = {
  /**
   * The Synthetic User is being read. Shown on its own on the first read;
   * while a refresh runs the header's Refresh shows it.
   */
  readonly loading: boolean;
  /** The last read failed; its retry and the header's Refresh read again. */
  readonly failed: boolean;
  /** The Synthetic User last read, if any. */
  readonly user: SyntheticUserDetail | undefined;
  /** The live DOM capture for the user's current generation, if any. */
  readonly snapshot: Inspection | null;
  /** Set when the person may not inspect Synthetic Users; replaces the screen. */
  readonly denial?: DenialView | undefined;
  /** Shows pause, resume and restart. */
  readonly canControl: boolean;
  /** Offers decision replay. */
  readonly canReplay: boolean;
  readonly onRefresh: () => void;
  /** Sends a control command once confirmed; its dialog shows the outcome. */
  readonly onCommand: (command: SyntheticUserCommand) => Promise<void>;
  readonly onOpen: (destination: SyntheticUserDestination) => void;
};

type ScreenFrame = {
  readonly breadcrumbs: readonly Ancestor[];
};

function ReadFailed(props: { onRetry: () => void }): JSX.Element {
  return (
    <Failure
      scope="section"
      title={<Trans>Synthetic User could not be loaded.</Trans>}
      body={<Trans>Check your connection and try again.</Trans>}
      retry={{ onClick: () => props.onRetry() }}
    />
  );
}

function SyntheticUserRecords(
  props: Pick<SyntheticUserScreenViewProps, 'canReplay' | 'onOpen'>
): JSX.Element {
  const { t } = useLingui();
  return (
    <Collection scope="topic" title={<Trans>Records</Trans>}>
      <Entry
        behavior="open"
        topic="eventLog"
        title={t`Event timeline`}
        description={t`What this Synthetic User recorded, newest first`}
        run={() => props.onOpen('events')}
        dataSet={{ testid: 'synthetic-user-open-events' }}
      />
      <Show when={props.canReplay}>
        <Entry
          behavior="open"
          topic="decisionReplay"
          title={t`Decision replay`}
          description={t`Whether the current Decision Policy makes its recorded choices`}
          run={() => props.onOpen('replay')}
          dataSet={{ testid: 'synthetic-user-open-replay' }}
        />
      </Show>
      <Entry
        behavior="open"
        topic="inspector"
        title={t`UI inspector`}
        description={t`A sanitized capture of its app's live screen`}
        run={() => props.onOpen('inspector')}
        dataSet={{ testid: 'synthetic-user-open-inspector' }}
      />
    </Collection>
  );
}

function SyntheticUserProfile(
  props: SyntheticUserScreenViewProps &
    ScreenFrame & { user: SyntheticUserDetail }
): JSX.Element {
  const { t } = useLingui();
  return (
    <Profile
      subject="automation"
      route="synthetic-user"
      trail={props.breadcrumbs}
      refresh={{
        label: t`Refresh`,
        pending: props.loading,
        run: props.onRefresh,
      }}
      portrait={<SyntheticUserAvatar user={props.user} purpose="automation" />}
      identity={<SyntheticUserIdentity user={props.user} />}
      related={
        <>
          <SyntheticUserStatus user={props.user} />
          <SyntheticUserDiagnostics user={props.user} />
        </>
      }
    >
      <Show when={props.failed}>
        <ReadFailed onRetry={props.onRefresh} />
      </Show>
      <SyntheticUserControls
        canControl={props.canControl}
        command={props.onCommand}
      />
      <SyntheticUserPersona persona={props.user.persona} />
      <SyntheticUserRecords canReplay={props.canReplay} onOpen={props.onOpen} />
      <SyntheticUserStatechart
        activity={props.user.activity}
        snapshot={props.snapshot}
      />
    </Profile>
  );
}

function SyntheticUserInspector(props: {
  readonly population: SyntheticUserScreenViewProps;
}): JSX.Element {
  const breadcrumbs = (): Ancestor[] =>
    panelCrumbs([{ name: <Trans>Control panel</Trans> }]);
  const actions = useRefreshAction(props.population);
  return (
    <Show
      when={props.population.user?.id}
      keyed
      fallback={
        <Page
          purpose="profile"
          route="synthetic-user"
          trail={breadcrumbs()}
          actions={actions()}
        >
          <Show when={props.population.failed}>
            <ReadFailed onRetry={props.population.onRefresh} />
          </Show>
          <Show when={props.population.loading}>
            <Loading
              scope="section"
              caption={<Trans>Reading Synthetic User…</Trans>}
            />
          </Show>
        </Page>
      }
    >
      {(_userId) => (
        <Show when={props.population.user}>
          {(user) => (
            <SyntheticUserProfile
              loading={props.population.loading}
              failed={props.population.failed}
              snapshot={props.population.snapshot}
              denial={props.population.denial}
              canControl={props.population.canControl}
              canReplay={props.population.canReplay}
              onRefresh={props.population.onRefresh}
              onCommand={props.population.onCommand}
              onOpen={props.population.onOpen}
              user={user()}
              breadcrumbs={breadcrumbs()}
            />
          )}
        </Show>
      )}
    </Show>
  );
}

/**
 * `/admin/observatory/synthetic-users/:id`, presentational: one Synthetic
 * User's control panel. It leads with who the Synthetic User is (its face,
 * name, Bot tag, whether it is paused and what it is doing), then pause,
 * resume and restart (each confirmed in a dialog that reports its
 * outcome), its persona, the ways to its event timeline, decision replay
 * and UI inspector (each a screen of its own) and its behavior statechart;
 * its status and diagnostics sit beside them on a desktop and after them
 * on a phone. Its loading, failed and denied states replace it.
 * `SyntheticUserScreen` wires it.
 */
export function SyntheticUserScreenView(
  props: SyntheticUserScreenViewProps
): JSX.Element {
  return (
    <Show
      when={props.denial}
      fallback={<SyntheticUserInspector population={props} />}
    >
      {(denial) => <SyntheticPopulationDenial denial={denial()} />}
    </Show>
  );
}
