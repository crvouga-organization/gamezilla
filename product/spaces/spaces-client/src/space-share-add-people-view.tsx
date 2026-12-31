import { Trans } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { MemberSearch } from '@platform/ui-semantic-client/semantic-profile';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { Match, Show, Switch } from 'solid-js';
import type { SpacePerson } from './space-person-view';
import { SpacePersonAvatar } from './space-person-view';

export type SpaceAddCandidate = SpacePerson & {
  readonly searchText: string;
};

export type SpaceAddOutcome =
  | { readonly kind: 'added'; readonly name: string }
  | {
      readonly kind: 'failed';
      readonly name: string;
      readonly failure: Error;
    };

export type SpaceShareAddPeopleViewProps = {
  readonly query: string;
  readonly onQueryChange: (query: string) => void;
  /** People to offer, already without those who have access. */
  readonly candidates: Pick<readonly SpaceAddCandidate[], 'length' | 'at'>;
  readonly onOpenChange?: ((open: boolean) => void) | undefined;
  /** The people search is still answering. */
  readonly searching: boolean;
  /** A person is being added; the search waits for the answer. */
  readonly adding: boolean;
  /** Shown instead of results when the viewer may not search people. */
  readonly access: { allowed: true } | { allowed: false; notice: JSX.Element };
  readonly onPick: (person: SpaceAddCandidate) => void;
  /** The last addition's answer, shown under the search. */
  readonly outcome?: SpaceAddOutcome | undefined;
  /** Tries a failed addition again. */
  readonly onRetry: () => void;
};

function AdditionFailed(props: {
  readonly outcome: Extract<SpaceAddOutcome, { kind: 'failed' }>;
  readonly onRetry: () => void;
}): JSX.Element {
  return (
    <Section purpose="heading" testId={Handles.spaceAddFailed}>
      <Section purpose="body">
        <Narrative
          purpose="annotation"
          meaning="failure"
          failure={props.outcome.failure}
        >
          <Trans>Couldn't add {props.outcome.name}.</Trans>
        </Narrative>
      </Section>
      <Action
        scope="item"
        purpose="alternative"
        run={() => props.onRetry()}
        label={<Trans>Try again</Trans>}
        dataSet={{ testid: Handles.spaceAddRetry }}
      />
    </Section>
  );
}

function AdditionStatus(
  props: Pick<SpaceShareAddPeopleViewProps, 'outcome' | 'onRetry'>
): JSX.Element {
  const added = () => {
    const outcome = props.outcome;
    return outcome?.kind === 'added' ? outcome : undefined;
  };
  const failed = () => {
    const outcome = props.outcome;
    return outcome?.kind === 'failed' ? outcome : undefined;
  };
  return (
    <Show when={added() !== undefined || failed() !== undefined}>
      <Section purpose="feedback">
        <Switch>
          <Match when={added()}>
            {(outcome) => (
              <Narrative
                purpose="annotation"
                meaning="success"
                dataSet={{ testid: Handles.spaceAddSuccess }}
              >
                <Trans>
                  {outcome().name} added. They'll find this space in Spaces,
                  under Shared with you.
                </Trans>
              </Narrative>
            )}
          </Match>
          <Match when={failed()}>
            {(outcome) => (
              <AdditionFailed
                outcome={outcome()}
                onRetry={() => props.onRetry()}
              />
            )}
          </Match>
        </Switch>
      </Section>
    </Show>
  );
}

/** The host's Add person button and searchable people picker in the action bar. */
export function SpaceShareAddPeopleView(
  props: SpaceShareAddPeopleViewProps
): JSX.Element {
  return (
    <Show when={props.access.allowed}>
      <MemberSearch
        results={props.candidates}
        onOpenChange={props.onOpenChange}
        query={props.query}
        change={props.onQueryChange}
        select={props.onPick}
        state={
          props.adding ? 'adding' : props.searching ? 'searching' : 'ready'
        }
        portrait={(person, purpose) => (
          <SpacePersonAvatar person={person} purpose={purpose} />
        )}
        identify={(id) => Handles.spaceAddPerson(id)}
        testId={Handles.spaceAddTrigger}
        queryId={Handles.spaceAddQuery}
      />
    </Show>
  );
}

/** Feedback after adding a person, or the search-denial notice when blocked. */
export function SpaceShareAddPeopleFeedback(
  props: Pick<SpaceShareAddPeopleViewProps, 'access' | 'outcome' | 'onRetry'>
): JSX.Element {
  const denied = () => (props.access.allowed ? undefined : props.access.notice);
  return (
    <Show when={props.access.allowed} fallback={denied()}>
      <AdditionStatus outcome={props.outcome} onRetry={() => props.onRetry()} />
    </Show>
  );
}
