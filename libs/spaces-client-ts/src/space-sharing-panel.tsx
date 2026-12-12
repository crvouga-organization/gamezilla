import { Handles } from '@libs/test-ids-shared-ts/handles';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { FriendsArt } from '@pkgs/ui-root-client-ts/illustration';
import { List } from '@pkgs/ui-root-client-ts/list';
import { Action, useOperation } from '@pkgs/ui-root-client-ts/semantic-action';
import { Heading, Narrative } from '@pkgs/ui-root-client-ts/semantic-content';
import { Empty, Loading } from '@pkgs/ui-root-client-ts/semantic-state';
import { HostStatus } from '@pkgs/ui-root-client-ts/semantic-status';

import { StackHorizontal, StackVertical } from '@pkgs/ui-root-client-ts/stack';

import type { JSX } from '@solidjs/web';
import { For, Match, Show, Switch } from 'solid-js';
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
    <StackVertical gap="sm">
      <Heading purpose="item">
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
        dataSet={{ testid: Handles.spaceCopyLink }}
      />
    </StackVertical>
  );
}

function SpaceShareUserRow(props: {
  readonly person: SpacePerson;
  readonly trailing: JSX.Element | null;
  readonly you?: boolean | undefined;
}): JSX.Element {
  return (
    <StackHorizontal
      align="center"
      gap="md"
      paddingX="lg"
      paddingY="sm"
      minHeight="row"
    >
      <SpacePersonAvatar person={props.person} size="md" />
      <StackVertical grow shrink>
        <Show
          when={props.you === true}
          fallback={<SpacePersonName person={props.person} purpose="member" />}
        >
          <Narrative purpose="item">
            <Trans>You</Trans>
          </Narrative>
        </Show>
      </StackVertical>
      <StackHorizontal align="center">{props.trailing}</StackHorizontal>
    </StackHorizontal>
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
          trailing={<HostStatus />}
        />
      </Match>
      <Match when={props.canManage}>
        <SpaceShareUserRow
          person={props.person}
          trailing={
            <Action
              scope="item"
              purpose="alternative"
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
      <Heading purpose="item">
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

function SharePeopleRows(props: SharePeopleRowsProps): JSX.Element {
  return (
    <>
      <Show
        when={props.peopleStatus === 'loading' && props.people.length === 0}
      >
        <Loading scope="item" caption={<Trans>Loading people…</Trans>} />
      </Show>
      <Show when={props.people.length > 0}>
        <List>
          <For each={props.people}>
            {(person) => (
              <PeopleAccessRow
                person={person}
                you={props.viewerId === person.id}
                isHost={props.hostId === person.id}
                canManage={props.canManage}
                onRemove={() => props.onRemovePerson(person)}
              />
            )}
          </For>
        </List>
      </Show>
    </>
  );
}

function SharePeopleEmptyState(
  props: Pick<
    SpaceSharingPanelProps,
    'canManage' | 'peopleStatus' | 'people' | 'hostId'
  >
): JSX.Element {
  return (
    <Show
      when={
        props.peopleStatus === 'ready' &&
        props.people.every((person) => person.id === props.hostId)
      }
    >
      <Empty
        scope="section"
        icon={FriendsArt}
        title={<Trans>No one added yet</Trans>}
        body={
          <Show
            when={props.canManage}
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

function SpaceSharePeopleList(props: SpaceSharingPanelProps): JSX.Element {
  return (
    <StackVertical gap="sm">
      <SharePeopleIntro canManage={props.canManage} />
      <SharePeopleRows {...props} />
      <SharePeopleEmptyState {...props} />
    </StackVertical>
  );
}

/** The link, invitations and access list shared by People and Settings. */
export function SpaceSharingPanel(props: SpaceSharingPanelProps): JSX.Element {
  return (
    <StackVertical gap="md">
      <SpaceShareLinkSection
        onCopyLink={props.onCopyLink}
        youHost={
          props.viewerId !== undefined && props.viewerId === props.hostId
        }
      />
      <Show when={props.canManage}>{props.addPeople}</Show>
      <SpaceSharePeopleList {...props} />
    </StackVertical>
  );
}
