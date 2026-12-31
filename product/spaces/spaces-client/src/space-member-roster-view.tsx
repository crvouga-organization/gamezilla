import { present } from '@platform/assert-shared/present';
import { Plural, Trans, useLingui } from '@platform/lingui-solid-client/macro';
import type { RoomActor } from '@platform/room-shared/types';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Narrative,
  Phrase,
} from '@platform/ui-semantic-client/semantic-content';
import { Field } from '@platform/ui-semantic-client/semantic-field';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Empty, Loading } from '@platform/ui-semantic-client/semantic-state';
import { SessionStatus } from '@platform/ui-semantic-client/semantic-status';
import {
  Presence,
  PresenceDevice,
  type PresenceEntry,
} from '@product/collab-ui-client/presence';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import {
  createMemo,
  createSignal,
  For,
  Match,
  mapArray,
  Show,
  Switch,
} from 'solid-js';
import { PlayerSafety, type SafetySubmission } from './player-safety';
import { useSpaceGameInvites } from './space-management-context';
import type { MemberConnection, MemberDevices } from './space-member-devices';
import type { SpacePerson } from './space-person-view';
import {
  SpacePersonAvatar,
  SpacePersonName,
  usePlayerSearch,
} from './space-person-view';
import type { SpacePresenceFace } from './space-presence-strip-view';
import { SpaceProbe } from './space-probe';

export type SpaceMemberRow = SpacePresenceFace & {
  readonly isYou: boolean;
  readonly devices: MemberConnection;
  readonly idle: boolean;
  readonly isHost: boolean;
};

export type SpaceMemberRosterViewProps = {
  readonly onSafety?: SafetySubmission | undefined;
  /** Connected people, in roster order. */
  readonly participants?: readonly string[] | undefined;
  readonly members: readonly SpaceMemberRow[];
  /** Live presence count for the presence probe; defaults to `members.length`. */
  readonly presentCount?: number | undefined;
  /** Whether the people list is still loading with no rows yet. */
  readonly loading?: boolean | undefined;
  readonly onInvited?: (() => void) | undefined;
  /** Action bar shown below the people list (Add person and Share). */
  readonly actions?: JSX.Element;
  /** Opens Share, right under the empty list's invitation when no action bar is shown. */
  readonly onShare?: (() => void) | undefined;
  /**
   * The host removes a guest from here: when given, each guest's row
   * (never the host's or the viewer's own) offers Remove.
   */
  readonly onRemove?: ((person: SpacePerson) => void) | undefined;
};

function InviteMember(props: {
  readonly name: string;
  readonly disabled: boolean | undefined;
  readonly onInvite: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Action
      scope="item"
      purpose="alternative"
      label={<Trans>Invite</Trans>}
      name={t`Invite ${props.name} to play`}
      disabled={props.disabled}
      run={props.onInvite}
      dataSet={{ testid: 'play-friend-challenge' }}
    />
  );
}

function RemoveMember(props: {
  readonly member: SpaceMemberRow;
  readonly onRemove?: ((person: SpacePerson) => void) | undefined;
}): JSX.Element {
  const { t } = useLingui();
  const removable = (): SpacePerson | null =>
    props.onRemove !== undefined && !props.member.isHost && !props.member.isYou
      ? props.member.person
      : null;
  const named = (person: SpacePerson): string =>
    person.name.trim() === '' ? t`Guest` : person.name;
  const removeName = () => {
    const person = removable();
    return person === null ? t`Remove` : t`Remove ${named(person)}`;
  };
  const removeTestId = (): string =>
    Handles.spaceRemovePerson(removable()?.id ?? props.member.actor.id);
  return (
    <Show when={removable() !== null}>
      <Action
        scope="item"
        purpose="support"
        label={<Trans>Remove</Trans>}
        name={removeName()}
        opens="dialog"
        run={() => {
          const person = removable();
          if (person !== null) props.onRemove?.(person);
        }}
        dataSet={{ testid: removeTestId() }}
      />
    </Show>
  );
}

type Connection = MemberDevices['connected'][number];

function DeviceList(props: { readonly devices: MemberDevices }): JSX.Element {
  const { t } = useLingui();
  const names = () => ({
    iphone: t`iPhone`,
    ipad: t`iPad`,
    android: t`Android`,
    chrome: t`Chrome tab`,
    safari: t`Safari tab`,
    firefox: t`Firefox tab`,
    edge: t`Edge tab`,
  });
  const label = (device: Connection) => {
    const same = props.devices.connected.filter(
      (item) => item.kind === device.kind
    );
    const name = device.kind ? names()[device.kind] : t`Device`;
    const number = same.indexOf(device) + 1;
    return same.length > 1 ? t`${name} ${number}` : name;
  };
  const form = ({ kind }: Connection) => {
    if (!kind) return 'unknown';
    return kind === 'iphone' || kind === 'ipad' || kind === 'android'
      ? 'mobile'
      : 'browser';
  };
  return (
    <For each={[true, false, null]}>
      {(role) => {
        const group = createMemo(() =>
          props.devices.connected.filter((device) => device.inControl === role)
        );
        return (
          <Show when={group().length}>
            <Show when={role !== null}>
              <Phrase purpose="label">
                {role ? t`In control` : t`Spectating`}
              </Phrase>
            </Show>
            <For each={group()}>
              {(device) => (
                <PresenceDevice form={form(device)}>
                  <Phrase purpose="metadata">
                    {label(device)}
                    <Show when={device.here}>{t` · Here`}</Show>
                  </Phrase>
                </PresenceDevice>
              )}
            </For>
          </Show>
        );
      }}
    </For>
  );
}

function DeviceRoles(props: {
  readonly devices: MemberDevices;
  readonly idle: JSX.Element;
}): JSX.Element {
  const [expanded, setExpanded] = createSignal(false);
  return (
    <>
      <Section purpose="attributes">
        {props.idle}
        <Section purpose="acknowledgement">
          <Action
            scope="item"
            purpose="support"
            label={
              <Plural
                value={props.devices.connected.length}
                one="# device"
                other="# devices"
              />
            }
            expanded={expanded()}
            run={() => setExpanded(!expanded())}
          />
        </Section>
      </Section>
      <Show when={expanded()}>
        <DeviceList devices={props.devices} />
      </Show>
    </>
  );
}

function MemberIdle(props: { readonly member: SpaceMemberRow }): JSX.Element {
  return (
    <Show when={props.member.idle}>
      <Phrase purpose="metadata">
        <Phrase
          purpose="citation"
          testId={Handles.spaceMemberIdle(props.member.actor.id)}
        >
          <Trans>Idle</Trans>
        </Phrase>
      </Phrase>
    </Show>
  );
}

function BotPresence(props: { readonly member: SpaceMemberRow }): JSX.Element {
  return (
    <Show
      when={!props.member.idle}
      fallback={<MemberIdle member={props.member} />}
    >
      <Phrase purpose="metadata">
        <Trans>Online</Trans>
      </Phrase>
    </Show>
  );
}

function MemberPresence(props: {
  readonly member: SpaceMemberRow;
}): JSX.Element {
  const devices = (): MemberDevices | null =>
    props.member.devices === 'unknown' ? null : props.member.devices;
  return (
    <Section
      purpose={props.member.person?.bot ? 'acknowledgement' : 'attendance'}
    >
      <Switch>
        <Match when={props.member.devices === 'unknown'}>
          <Phrase purpose="metadata">–</Phrase>
        </Match>
        <Match when={devices() === null}>
          <Phrase purpose="metadata">
            <Trans>Offline</Trans>
          </Phrase>
        </Match>
        <Match when={devices()?.connected.length === 0}>
          <Phrase purpose="metadata">
            <Trans>In lobby</Trans>
          </Phrase>
        </Match>
        <Match when={devices()}>
          {(connected) => (
            <>
              <Show
                when={!props.member.person?.bot}
                fallback={<BotPresence member={props.member} />}
              >
                <DeviceRoles
                  devices={connected()}
                  idle={<MemberIdle member={props.member} />}
                />
              </Show>
              <Show when={connected().controllerAbsent}>
                <Phrase purpose="annotation" meaning="warning">
                  <Trans>Controlling device offline</Trans>
                </Phrase>
              </Show>
            </>
          )}
        </Match>
      </Switch>
    </Section>
  );
}

function useRosterInvites(props: SpaceMemberRosterViewProps) {
  const offered = useSpaceGameInvites();
  const game = () => (props.onInvited ? offered() : null);
  const [pending, setPending] = createSignal(false);
  const players = createMemo(
    () => new Map(game()?.players.map((player) => [player.person, player]))
  );
  const invite = (id: string) => {
    const current = game();
    if (
      !current ||
      current.disabled ||
      pending() ||
      players().get(id)?.disabled !== false
    )
      return;
    setPending(true);
    void current.invite(id).then(props.onInvited, () => setPending(false));
  };
  return {
    players,
    invite,
    disabled: () => pending() || game()?.disabled === true,
  };
}

type RosterRowArgs = {
  readonly safety: () => SafetySubmission | undefined;
  readonly invites: ReturnType<typeof useRosterInvites>;
  readonly id: string;
  readonly member: () => SpaceMemberRow;
  readonly you: () => string;
  readonly unnamed: () => string;
  readonly onRemove: () => ((person: SpacePerson) => void) | undefined;
};

function rosterTitle({ safety, id, member, you, unnamed }: RosterRowArgs) {
  return (
    <Section purpose="summary">
      <Section purpose="attributes">
        <Section purpose="name">
          <Show when={!member().isYou} fallback={you()}>
            <Show when={member().person} fallback={unnamed()}>
              {(person) => (
                <SpacePersonName
                  person={person()}
                  testId={Handles.spaceMemberName(id)}
                  purpose="participant"
                />
              )}
            </Show>
          </Show>
        </Section>
        <Show when={member().isHost}>
          <Section purpose="attribute">
            <SessionStatus state="host" />
          </Section>
        </Show>
      </Section>
      <MemberPresence member={member()} />
      <Show when={!member().isYou && !member().person?.bot}>
        <PlayerSafety
          compact
          userId={id}
          name={member().person?.name || unnamed()}
          submit={safety()}
        />
      </Show>
    </Section>
  );
}

function rosterRow(args: RosterRowArgs): PresenceEntry {
  const { id, member, unnamed, onRemove, invites } = args;
  return {
    get client() {
      return member().actor;
    },
    title: rosterTitle(args),
    get state() {
      const { devices, idle } = member();
      if (devices === 'unknown') return 'unknown';
      if (devices === null) return 'absent';
      return idle ? 'idle' : 'present';
    },
    details: (
      <Section purpose="sequence">
        <Show when={!member().isYou && invites.players().has(id)}>
          <InviteMember
            name={member().person?.name || unnamed()}
            disabled={invites.disabled() || invites.players().get(id)?.disabled}
            onInvite={() => invites.invite(id)}
          />
        </Show>
        <RemoveMember member={member()} onRemove={onRemove()} />
      </Section>
    ),
    testId: Handles.spaceMemberRow(id),
  };
}

function RosterEmpty(props: {
  readonly hasActions: boolean;
  readonly onShare?: (() => void) | undefined;
}): JSX.Element {
  const canInvite = () => props.hasActions || props.onShare !== undefined;
  return (
    <Empty
      scope="section"
      subject="friends"
      title={
        canInvite() ? (
          <Trans>No one else is here yet</Trans>
        ) : (
          <Trans>Can’t see who’s here</Trans>
        )
      }
      body={
        canInvite() ? (
          <Trans>Send the space link to invite people.</Trans>
        ) : (
          <Trans>Waiting for the space to reconnect.</Trans>
        )
      }
      action={
        props.hasActions || props.onShare === undefined
          ? undefined
          : { label: <Trans>Invite people</Trans>, onClick: props.onShare }
      }
    />
  );
}

function sameIds(
  previous: readonly string[],
  next: readonly string[]
): boolean {
  return (
    previous.length === next.length &&
    previous.every((id, index) => id === next[index])
  );
}

function useStableRosterRows(props: SpaceMemberRosterViewProps) {
  const { t } = useLingui();
  const invites = useRosterInvites(props);
  const search = usePlayerSearch(
    () => props.members,
    (member) => member.person?.name ?? '',
    () => invites.players().size
  );
  const membersById = createMemo(() => {
    const byId = new Map<string, SpaceMemberRow>();
    for (const member of search.results()) {
      if (!byId.has(member.actor.id)) byId.set(member.actor.id, member);
    }
    return byId;
  });
  const memberIds = createMemo(() => [...membersById().keys()], {
    equals: sameIds,
  });
  const rows = mapArray(memberIds, (id) => {
    const initial = present(
      membersById().get(id),
      'member row for listed actor'
    );
    const member = createMemo(() => membersById().get(id) ?? initial);
    return rosterRow({
      safety: () => props.onSafety,
      invites,
      id,
      member,
      you: () => t`You`,
      unnamed: () => t`Guest`,
      onRemove: () => props.onRemove,
    });
  });
  const personOf = (actor: RoomActor): SpacePerson | null =>
    membersById().get(actor.id)?.person ?? null;
  return { rows, personOf, search };
}

/** Shows who is in the space, their connection status and the actions available to the viewer. */
export function SpaceMemberRosterView(
  props: SpaceMemberRosterViewProps
): JSX.Element {
  const { t } = useLingui();
  const { rows, personOf, search } = useStableRosterRows(props);
  return (
    <Section purpose="workflow">
      {props.actions}
      <Show when={search.searchable()}>
        <Field
          meaning="search"
          accessibleName={t`Find a player`}
          placeholder={t`Find a player`}
          value={search.query() ?? ''}
          onEdit={search.setQuery}
          dataSet={{ testid: 'play-friend-search', sensitive: 'true' }}
        />
      </Show>
      <Switch
        fallback={
          <RosterEmpty
            hasActions={props.actions !== undefined}
            onShare={props.onShare}
          />
        }
      >
        <Match when={search.query() && rows().length === 0}>
          <Narrative purpose="metadata" update="event">
            <Trans>No matching players</Trans>
          </Narrative>
        </Match>
        <Match when={props.loading === true && rows().length === 0}>
          <Loading scope="item" caption={<Trans>Loading people…</Trans>} />
        </Match>
        <Match when={rows().length > 0}>
          <Presence
            purpose="directory"
            rows={rows()}
            participants={props.participants}
            portrait={(actor) => (
              <SpacePersonAvatar person={personOf(actor)} purpose="roster" />
            )}
          />
        </Match>
      </Switch>
      <SpaceProbe testId={Handles.spacePresenceCount}>
        {props.presentCount ?? rows().length}
      </SpaceProbe>
    </Section>
  );
}
