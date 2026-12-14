import type { LocalizedString } from '@pkgs/i18n-shared-ts/localized-string';
import type { RoomActor } from '@pkgs/room-root-shared-ts/types';
import { avatarPixels, avatarSizePx } from '@pkgs/ui-root-client-ts/avatar';
import { AvatarGroup } from '@pkgs/ui-root-client-ts/avatar-group';
import { List, ListItem } from '@pkgs/ui-root-client-ts/list';
import { StatusDot } from '@pkgs/ui-root-client-ts/status-dot';
import { participantInk } from '@pkgs/ui-root-shared-ts/color-palette';
import { componentDataAttrs } from '@pkgs/ui-root-shared-ts/component-id';
import { Indicator } from '@pkgs/ui-semantic-client-ts/semantic-status';
import type { JSX } from '@solidjs/web';
import { createMemo, For } from 'solid-js';
import { ParticipantColorRing } from '../participant-color-ring/index';

export type PresenceEntry = {
  readonly client: RoomActor;
  readonly title: JSX.Element;
  readonly subtitle?: LocalizedString;
  readonly state: 'present' | 'idle' | 'absent';
  readonly details?: JSX.Element;
  readonly testId?: string;
};

type Roster = {
  purpose: 'directory';
  rows: readonly PresenceEntry[];
  participants?: readonly string[] | undefined;
};
type Attending = {
  purpose: 'activity';
  clients: readonly RoomActor[];
  view?: { name: LocalizedString; run: () => void };
};
type Member = {
  purpose: 'contributor';
  members: readonly string[];
  participant: string;
};
type WithPortrait = { portrait: (actor: RoomActor) => JSX.Element };
type PresenceProps =
  | (Roster & WithPortrait)
  | (Attending & WithPortrait)
  | Member;

function rosterList(props: Roster & WithPortrait): JSX.Element {
  const ink = createMemo(() =>
    participantInk(
      props.participants ?? props.rows.map(({ client }) => client.id)
    )
  );
  return (
    <List {...componentDataAttrs('PresenceRosterList', undefined)}>
      <For each={props.rows}>
        {(row) => (
          <ListItem
            title={row.title}
            subtitle={row.subtitle}
            leading={
              <div class="box flex-row gap-2 items-center">
                <ParticipantColorRing color={ink()(row.client.id)} size={40}>
                  {props.portrait(row.client)}
                </ParticipantColorRing>
                <Indicator
                  subject="person"
                  state={
                    row.state === 'absent'
                      ? 'offline'
                      : row.state === 'idle'
                        ? 'warning'
                        : 'online'
                  }
                />
              </div>
            }
            trailing={row.details}
            dataSet={
              row.testId === undefined ? undefined : { testid: row.testId }
            }
          />
        )}
      </For>
    </List>
  );
}

function attendance(props: Attending & WithPortrait): JSX.Element {
  const size = avatarSizePx('sm') + 4;
  const colors = createMemo(() =>
    participantInk(props.clients.map((c) => c.id))
  );
  return (
    <AvatarGroup
      size={avatarPixels(size)}
      total={props.clients.length}
      maxVisible={3}
      onClick={props.view?.run}
      aria-label={props.view?.name}
      {...componentDataAttrs('PresenceStrip', undefined)}
    >
      <For each={props.clients.slice(0, 3)}>
        {(client) => (
          <ParticipantColorRing color={colors()(client.id)} size={size}>
            {props.portrait(client)}
          </ParticipantColorRing>
        )}
      </For>
    </AvatarGroup>
  );
}

/** Identifies people sharing a space and connects each contribution to its author. */
export function Presence(props: PresenceProps): JSX.Element {
  const content = createMemo(() => {
    if (props.purpose === 'directory') return rosterList(props);
    if (props.purpose === 'activity') return attendance(props);
    const colors = createMemo(() => participantInk(props.members));
    return <StatusDot color={colors()(props.participant)} size="sm" />;
  });
  return <>{content()}</>;
}
