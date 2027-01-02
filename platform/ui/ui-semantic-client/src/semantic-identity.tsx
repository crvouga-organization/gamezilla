import { Trans } from '@platform/lingui-solid-client/macro';
import { Badge } from '@platform/ui-client/badge';
import { PlacedHeading } from '@platform/ui-client/heading';
import { lateIllustration } from '@platform/ui-client/illustration-late';
import {
  AutomationArt,
  GamesArt,
  HomeArt,
  NotificationsArt,
  ProfileArt,
  SearchArt,
} from '@platform/ui-client/illustration-nav';
import { NameText } from '@platform/ui-client/name-text';
import { StackHorizontal, StackVertical } from '@platform/ui-client/stack';
import { P, Text, type TextProps } from '@platform/ui-client/text';
import type { JSX } from '@solidjs/web';
import { createMemo, For, Match, Show, Switch } from 'solid-js';
import {
  type Audience,
  headingPolicy,
  type PortraitPurpose,
  peoplePolicy,
  portraitPolicy,
} from './content-policy';

const identities = {
  mention: { variant: 'inherit' },
  profile: {},
  player: { variant: 'label' },
  guest: { variant: 'caption' },
  member: { variant: 'rowTitle', lines: 1 },
  participant: { variant: 'body', lines: 3 },
  account: { variant: 'body', lines: 1 },
  author: { variant: 'caption', lines: 1 },
  match: { variant: 'label', lines: 1 },
} as const satisfies Record<string, Pick<TextProps, 'variant' | 'lines'>>;

export type IdentityPurpose = keyof typeof identities;

type IdentityProps = {
  purpose?: IdentityPurpose | undefined;
  name: string;
  automationId?: string | undefined;
  testId?: string | undefined;
};

function ProfileIdentityHeading(props: {
  readonly name: string;
  readonly testId?: string | undefined;
}): JSX.Element {
  const plan = () => headingPolicy('identity', props.name.length);
  return (
    <PlacedHeading plan={plan()} testId={props.testId}>
      <NameText name={props.name} />
    </PlacedHeading>
  );
}

/** An account name, including its automation disclosure wherever the account appears. */
export function Identity(props: IdentityProps): JSX.Element {
  const plan = (): Pick<TextProps, 'variant' | 'lines'> =>
    identities[props.purpose ?? 'mention'];
  const automation = () => (
    <Show when={props.automationId}>
      {(id) => (
        <Badge
          label={<Trans>Bot</Trans>}
          intent="neutral"
          size="sm"
          tone="subtle"
          dataSet={{ testid: 'account-automation-' + id() }}
        />
      )}
    </Show>
  );
  return (
    <Switch
      fallback={
        <>
          <Text variant={plan().variant} testId={props.testId}>
            <NameText name={props.name} />
          </Text>
          {automation()}
        </>
      }
    >
      <Match when={props.purpose === 'profile'}>
        <StackHorizontal wrap align="center" gap="xs">
          <ProfileIdentityHeading name={props.name} testId={props.testId} />
          {automation()}
        </StackHorizontal>
      </Match>
      <Match when={plan().lines !== undefined}>
        <StackHorizontal align="center" gap="xs">
          <StackVertical shrink>
            <P
              variant={plan().variant}
              lines={plan().lines}
              testId={props.testId}
            >
              <NameText name={props.name} />
            </P>
          </StackVertical>
          {automation()}
        </StackHorizontal>
      </Match>
    </Switch>
  );
}

import { Avatar, avatarInitials } from '@platform/ui-client/avatar';
import { AvatarGroup } from '@platform/ui-client/avatar-group';
import { ShuffleIcon } from '@platform/ui-client/icons-opening';

export {
  type CompanionQuery,
  CompanionVoiceProvider,
} from '@platform/ui-client/companion-voice';
export type { PortraitPurpose };

type PortraitProps = { purpose: PortraitPurpose } & (
  | {
      subject: 'person';
      name?: string | null | undefined;
      id?: string | undefined;
    }
  | { subject: 'artwork'; artwork: (resolution: number) => string | undefined }
  | { subject: 'unassigned' | 'self' | 'guest' | 'bot' | 'vacancy' }
  | { subject: 'random'; purpose: 'variantChoice' }
);

function portraitKind(subject: PortraitProps['subject']) {
  switch (subject) {
    case 'bot':
      return 'bot';
    case 'guest':
      return 'guest';
    case 'vacancy':
      return 'emptySeat';
    default:
      return 'person';
  }
}

function letters(props: PortraitProps) {
  if (props.subject !== 'person') return undefined;
  const value = avatarInitials(props.name ?? '');
  return value.length > 0 ? value : undefined;
}

export function portraitArtwork(
  purpose: PortraitPurpose,
  draw: (resolution: number) => string | undefined
) {
  return draw(portraitPolicy(purpose) === 'xs' ? 48 : 96);
}

export function Portrait(props: PortraitProps): JSX.Element {
  const artwork = createMemo(() =>
    props.subject === 'artwork'
      ? portraitArtwork(props.purpose, props.artwork)
      : undefined
  );
  return (
    <Avatar
      kind={portraitKind(props.subject)}
      size={portraitPolicy(props.purpose)}
      you={props.subject === 'self'}
      initials={letters(props)}
      tintKey={props.subject === 'person' ? props.id : undefined}
      background={props.subject === 'artwork' ? 'surface' : undefined}
      ring={
        props.subject === 'random' || props.subject === 'unassigned'
          ? false
          : undefined
      }
      icon={props.subject === 'random' ? ShuffleIcon : undefined}
      svg={artwork()}
    />
  );
}

export function People<T>(props: {
  audience: Audience;
  people: readonly T[];
  member: (
    person: T,
    purpose: PortraitPurpose,
    index: () => number
  ) => JSX.Element;
}): JSX.Element {
  const policy = () => peoplePolicy(props.audience);
  const visible = createMemo(() => props.people.slice(0, policy().limit));
  return (
    <AvatarGroup
      size={portraitPolicy(policy().purpose)}
      maxVisible={policy().limit}
      total={props.people.length}
      ringColor="surface"
    >
      <For each={visible()}>
        {(person, index) => props.member(person, policy().purpose, index)}
      </For>
    </AvatarGroup>
  );
}

import { MonogramTile } from '@platform/ui-client/monogram-tile';
import { OverflowMenuTrigger } from '@platform/ui-client/overflow-menu-trigger';

export function AccountMenuTrigger(props: {
  readonly label: string;
  readonly testId?: string | undefined;
  readonly onOpen: () => void;
  readonly onPreload?: (() => void) | undefined;
  readonly children: JSX.Element;
}): JSX.Element {
  return (
    <OverflowMenuTrigger
      aria-label={props.label}
      onClick={props.onOpen}
      onPreload={props.onPreload}
      dataSet={
        props.testId === undefined ? undefined : { testid: props.testId }
      }
    >
      {props.children}
    </OverflowMenuTrigger>
  );
}

export function Emblem(
  props:
    | {
        subject: 'space';
        spaceId: string;
        title: string;
        use?: 'presence' | 'directory';
      }
    | { subject: 'game'; gameId: string }
): JSX.Element {
  return (
    <MonogramTile
      seed={props.subject === 'space' ? props.spaceId : props.gameId}
      name={props.subject === 'space' ? props.title : props.gameId}
      size={props.subject === 'space' && props.use === 'presence' ? 'xs' : 'md'}
    />
  );
}

export const topics = {
  home: HomeArt,
  friends: lateIllustration('FriendsArt'),
  games: GamesArt,
  play: lateIllustration('DiceArt'),
  study: lateIllustration('NotebookArt'),
  create: lateIllustration('IdeaArt'),
  findPlayers: lateIllustration('MagnetArt'),
  survival: lateIllustration('HeartArt'),
  device: lateIllustration('DeviceArt'),
  history: lateIllustration('HistoryArt'),
  profile: ProfileArt,
  search: SearchArt,
  matchmaking: lateIllustration('MatchmakingArt'),
  stats: lateIllustration('StatsArt'),
  archive: lateIllustration('ArchiveArt'),
  notifications: NotificationsArt,
  books: lateIllustration('BooksArt'),
  puzzle: lateIllustration('PuzzleArt'),
  calendar: lateIllustration('CalendarArt'),
  fire: lateIllustration('FireArt'),
  tournaments: lateIllustration('TournamentsArt'),
  automation: AutomationArt,
  rewards: lateIllustration('RewardsArt'),
  victory: lateIllustration('VictoryArt'),
  settings: lateIllustration('SettingsArt'),
  theme: lateIllustration('ThemeArt'),
  rules: lateIllustration('RulesArt'),
  'time-control': lateIllustration('TimeControlArt'),
  locked: lateIllustration('LockArt'),
  private: lateIllustration('LockArt'),
  offline: lateIllustration('OfflineArt'),
  information: lateIllustration('InfoArt'),
  permission: lateIllustration('KeyArt'),
  quota: lateIllustration('HourglassArt'),
  failure: lateIllustration('CrossArt'),
} as const;
