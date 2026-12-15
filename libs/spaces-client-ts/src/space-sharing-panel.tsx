import { Handles } from '@libs/test-ids-shared-ts/handles';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Entries } from '@pkgs/ui-records-client-ts/listing';
import {
  Action,
  useOperation,
} from '@pkgs/ui-semantic-client-ts/semantic-action';

import {
  Heading,
  Narrative,
} from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Empty, Loading } from '@pkgs/ui-semantic-client-ts/semantic-state';
import { SessionStatus } from '@pkgs/ui-semantic-client-ts/semantic-status';

import type { JSX } from '@solidjs/web';
import { Match, Show, Switch } from 'solid-js';
import type { SpacePerson } from './space-person-view';
import { SpacePersonAvatar, SpacePersonName } from './space-person-view';

export type SpaceSharingPanelProps = {
  /** Copies the space link; a toast says it did, or that it could not. */
  readonly onCopyLink: () => Promise<void>;
  /** The host may add and remove people. */
  readonly canManage: boolean;
  /** The add-people search, shown while `canManage`. */
  readonly addPeople?: JSX.Element;
  /** Whether the people with access are still being read. */
  readonly peopleStatus: 'loading' | 'ready';
  /** People with access, host included. */
  readonly people: readonly SpacePerson[];
  readonly hostId: string | null;
  /** The viewer's own id: their row reads "You". */
  readonly viewerId?: string | undefined;
  readonly onRemovePerson: (person: SpacePerson) => void;
};

function SpaceShareLinkSection(props: {
  readonly onCopyLink: () => Promise<void>;
  readonly youHost: boolean;
}): JSX.Element {
  const { t } = useLingui();
  const copyButton = useOperation({
    operation: () => props.onCopyLink(),
    get labels() {
      return {
        idle: t`Copy link`,
        loading: t`Copying…`,
        success: t`Link copied`,
        error: t`Couldn't copy`,
      };
    },
  });
  return (
    <Section purpose="description">
      <Heading purpose="section">
        <Trans>Invite with a link</Trans>
      </Heading>
      <Narrative purpose="annotation">
        <Show
          when={props.youHost}
          fallback={
            <Trans>
              Anyone with the link can join while the host is online.
            </Trans>
          }
        >
          <Trans>Anyone with the link can join while you're online.</Trans>
        </Show>
      </Narrative>
      <Action
        operation={copyButton}
        task="copy"
        dataSet={{ testid: Handles.spaceCopyLink }}
      />
    </Section>
  );
}

function SpaceShareUserRow(props: {
  readonly person: SpacePerson;
  readonly trailing: JSX.Element | null;
  readonly you?: boolean | undefined;
}): JSX.Element {
  return (
    <Section purpose="membership">
      <SpacePersonAvatar person={props.person} purpose="directory" />
      <Section purpose="body">
        <Show
          when={props.you === true}
          fallback={<SpacePersonName person={props.person} purpose="member" />}
        >
          <Narrative purpose="item">
            <Trans>You</Trans>
          </Narrative>
        </Show>
      </Section>
      <Section purpose="indicator">{props.trailing}</Section>
    </Section>
  );
}

function PeopleAccessRow(props: {
  readonly person: SpacePerson;
  readonly you: boolean;
  readonly isHost: boolean;
  readonly canManage: boolean;
  readonly onRemove: () => void;
}): JSX.Element {
  return (
    <Switch
      fallback={
        <SpaceShareUserRow
          person={props.person}
          you={props.you}
          trailing={null}
        />
      }
    >
      <Match when={props.isHost}>
        <SpaceShareUserRow
          person={props.person}
          you={props.you}
          trailing={<SessionStatus state="host" />}
        />
      </Match>
      <Match when={props.canManage}>
        <SpaceShareUserRow
          person={props.person}
          trailing={
            <Action
              scope="item"
              purpose="request-removal"
              run={() => props.onRemove()}
              dataSet={{ testid: Handles.spaceRemovePerson(props.person.id) }}
              label={<Trans>Remove</Trans>}
            />
          }
        />
      </Match>
    </Switch>
  );
}

function SharePeopleIntro(props: { readonly canManage: boolean }): JSX.Element {
  return (
    <>
      <Heading purpose="section">
        <Trans>People with access</Trans>
      </Heading>
      <Show when={!props.canManage}>
        <Narrative purpose="annotation">
          <Trans>
            People the host adds find this space in Spaces, under Shared with
            you.
          </Trans>
        </Narrative>
      </Show>
    </>
  );
}

type SharePeopleRowsProps = Pick<
  SpaceSharingPanelProps,
  | 'canManage'
  | 'peopleStatus'
  | 'people'
  | 'hostId'
  | 'viewerId'
  | 'onRemovePerson'
>;

function SharePeopleRows(props: {
  readonly space: SharePeopleRowsProps;
}): JSX.Element {
  return (
    <>
      <Show
        when={
          props.space.peopleStatus === 'loading' &&
          props.space.people.length === 0
        }
      >
        <Loading scope="item" caption={<Trans>Loading people…</Trans>} />
      </Show>
      <Show when={props.space.people.length > 0}>
        <Entries
          purpose="access"
          items={props.space.people}
          describe={(person) => (
            <PeopleAccessRow
              person={person}
              you={props.space.viewerId === person.id}
              isHost={props.space.hostId === person.id}
              canManage={props.space.canManage}
              onRemove={() => props.space.onRemovePerson(person)}
            />
          )}
        />
      </Show>
    </>
  );
}

function SharePeopleEmptyState(props: {
  readonly space: Pick<
    SpaceSharingPanelProps,
    'canManage' | 'peopleStatus' | 'people' | 'hostId'
  >;
}): JSX.Element {
  return (
    <Show
      when={
        props.space.peopleStatus === 'ready' &&
        props.space.people.every((person) => person.id === props.space.hostId)
      }
    >
      <Empty
        scope="section"
        subject="friends"
        title={<Trans>No one added yet</Trans>}
        body={
          <Show
            when={props.space.canManage}
            fallback={<Trans>Copy the link above to invite people.</Trans>}
          >
            <Trans>
              Search above to add people, or copy the link to invite anyone.
            </Trans>
          </Show>
        }
      />
    </Show>
  );
}

function SpaceSharePeopleList(props: {
  readonly space: SpaceSharingPanelProps;
}): JSX.Element {
  return (
    <Section purpose="collection">
      <SharePeopleIntro canManage={props.space.canManage} />
      <SharePeopleRows space={props.space} />
      <SharePeopleEmptyState space={props.space} />
    </Section>
  );
}

/** The link, invitations and access list shared by People and Settings. */
export function SpaceSharingPanel(props: SpaceSharingPanelProps): JSX.Element {
  return (
    <Section purpose="workflow">
      <SpaceShareLinkSection
        onCopyLink={props.onCopyLink}
        youHost={
          props.viewerId !== undefined && props.viewerId === props.hostId
        }
      />
      <Show when={props.canManage}>{props.addPeople}</Show>
      <SpaceSharePeopleList space={props} />
    </Section>
  );
}
