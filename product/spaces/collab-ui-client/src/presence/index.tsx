import type { LocalizedString } from '@platform/i18n-shared/localized-string';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import type { RoomActor } from '@platform/room-shared/types';
import { avatarPixels, avatarSizePx } from '@platform/ui-client/avatar';
import { AvatarGroup } from '@platform/ui-client/avatar-group';
import { Icon } from '@platform/ui-client/icon';
import {
  CompassIcon,
  MonitorIcon,
  SmartphoneIcon,
} from '@platform/ui-client/icons';
import { List, ListItem } from '@platform/ui-client/list';
import { ScrollView } from '@platform/ui-client/scroll-view';
import { StatusDot } from '@platform/ui-client/status-dot';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { participantInk } from '@platform/ui-shared/color-palette';
import { componentDataAttrs } from '@platform/ui-shared/component-id';
import { spacing } from '@platform/ui-shared/scale';
import type { JSX } from '@solidjs/web';
import { createMemo, For } from 'solid-js';
import { ParticipantColorRing } from '../participant-color-ring/index';
import styles from './roster-invitation.module.css';

export type PresenceEntry = {
  readonly client: RoomActor;
  readonly title: JSX.Element;
  readonly subtitle?: LocalizedString;
  readonly state: 'present' | 'idle' | 'absent' | 'unknown';
  readonly details?: JSX.Element;
  readonly testId?: string;
};

const PRESENCE_DOT = {
  present: 'online',
  idle: 'warning',
  absent: 'offline',
  unknown: undefined,
} as const;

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
                <ParticipantColorRing
                  color={ink()(row.client.id)}
                  size={spacing[10]}
                >
                  {props.portrait(row.client)}
                </ParticipantColorRing>
                <StatusDot
                  size="sm"
                  status={PRESENCE_DOT[row.state]}
                  color={row.state === 'unknown' ? 'transparent' : undefined}
                />
              </div>
            }
            trailing={row.details}
            trailingWraps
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
  const size = avatarSizePx('sm') + spacing[1];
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

/** The list scrolls independently so Invite never covers a person's controls. */
export function RosterWithInvitation(props: {
  readonly open: () => void;
  readonly testId: string;
  readonly children: JSX.Element;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <div class={styles['roster']}>
      <ScrollView
        role="region"
        aria-label={t`People in this space`}
        flushEdge={false}
      >
        {props.children}
      </ScrollView>
      <Action
        purpose="primary"
        task="invite"
        label={<Trans>Invite people</Trans>}
        opens="dialog"
        run={props.open}
        dataSet={{ testid: props.testId }}
      />
    </div>
  );
}

/** One connected phone, tablet or browser in the expanded People list. */
export function PresenceDevice(props: {
  readonly form: 'mobile' | 'browser' | 'unknown';
  readonly children: JSX.Element;
}): JSX.Element {
  return (
    <div class="box flex-row items-center gap-2">
      <Icon
        icon={
          props.form === 'mobile'
            ? SmartphoneIcon
            : props.form === 'browser'
              ? CompassIcon
              : MonitorIcon
        }
        size="sm"
        tone="secondary"
      />
      {props.children}
    </div>
  );
}
