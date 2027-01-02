import type { LocalizedString } from '@platform/i18n-shared/localized-string';
import {
  CheckCheckIcon,
  ChevronRightIcon,
  CircleCheckIcon,
  CodeIcon,
  DatabaseIcon,
  DoorOpenIcon,
  FlaskConicalIcon,
  GaugeIcon,
  HistoryIcon,
  LockIcon,
  LogOutIcon,
  MonitorIcon,
  PlusIcon,
  RadioIcon,
  SaveIcon,
  SearchIcon,
  ServerIcon,
  ShuffleIcon,
  SlidersHorizontalIcon,
  SmartphoneIcon,
  UserIcon,
  UserPlusIcon,
} from '@platform/ui-client/icons';
import {
  ArchiveArt,
  AutomationArt,
  BoardArt,
  BooksArt,
  ChatArt,
  CheckArt,
  CompassArt,
  CrossArt,
  DeviceArt,
  DiceArt,
  DownloadArt,
  ExchangeArt,
  FlagArt,
  FriendsArt,
  GaugeArt,
  HandArt,
  HeadphonesArt,
  HistoryArt,
  IdeaArt,
  InfoArt,
  KeyArt,
  LeaveArt,
  LockArt,
  MonitorArt,
  MoveArt,
  NotebookArt,
  NotificationsArt,
  OfflineArt,
  PaddleArt,
  PagesArt,
  PauseArt,
  PaymentArt,
  PencilArt,
  ProfileArt,
  PuzzleArt,
  RefreshArt,
  RemoveArt,
  ScrollArt,
  SearchArt,
  SettingsArt,
  SlidersArt,
  StarArt,
  StatsArt,
  TableArt,
  TargetArt,
  ThemeArt,
  UndoArt,
  WifiArt,
} from '@platform/ui-client/illustration';
import { MenuList } from '@platform/ui-client/menu-list';
import { MenuRow, MenuRowActionMark } from '@platform/ui-client/menu-row';
import {
  MenuSection,
  MenuSectionContent,
} from '@platform/ui-client/menu-section';
import { P } from '@platform/ui-client/text';
import { VisuallyHidden } from '@platform/ui-client/visually-hidden';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import type { Tracking } from './structure-policy';
import { type EntrySubject, entryPolicy } from './structure-policy';

export type { EntrySubject };

type Common = { dataSet?: Tracking | undefined };
type CollectionProps = Common & { children: JSX.Element } & (
    | {
        scope: 'sequence';
        /** Keep the rows' room while they are not offered, so what is around them never moves. */
        withheld?: boolean | undefined;
        title?: never;
        summary?: never;
        help?: never;
        note?: never;
        requirement?: never;
      }
    | ({
        scope: 'topic' | 'directory';
        withheld?: never;
        title?: JSX.Element;
        /** What to know before the rows, under the title at every width. */
        summary?: JSX.Element;
        /** Optional Details trigger beside the heading. */
        help?: JSX.Element;
      } & (
        | {
            /** A remark about the rows, read after them. */
            note?: JSX.Element;
            requirement?: never;
          }
        | { requirement: JSX.Element; note?: never }
      ))
  );

/** A standalone topic, a directory with its own collection, or a sequence belonging to a parent topic. */
export function Collection(props: CollectionProps): JSX.Element {
  return (
    <Show
      when={props.scope === 'sequence'}
      fallback={
        <MenuSection
          title={props.title}
          description={props.summary}
          help={props.help}
          footer={props.requirement ?? props.note}
          footerInside={'requirement' in props}
          ownPanel={props.scope === 'directory'}
          dataSet={props.dataSet}
        >
          {props.children}
        </MenuSection>
      }
    >
      <MenuList withheld={props.withheld} dataSet={props.dataSet}>
        {props.children}
      </MenuList>
    </Show>
  );
}

type Activation =
  | (Visit & { whenAvailable?: never })
  | (LocalActivation & { navigate?: never; whenAvailable?: never })
  | {
      behavior: 'open' | 'perform' | 'choose';
      /** Render a read-only record while the domain capability is absent. */
      whenAvailable: (() => void) | undefined;
      run?: never;
      navigate?: never;
      href?: never;
      expanded?: never;
    };

type Visit = {
  behavior: 'visit';
  href: string;
  /** Omit for native links. The router receives the same URL as the anchor. */
  navigate?: (href: string) => void;
  run?: never;
  expanded?: never;
};

type LocalActivation =
  | { behavior: 'read'; run?: never; href?: never; expanded?: never }
  | {
      behavior: 'open' | 'perform' | 'choose';
      run: () => void;
      href?: never;
      expanded?: never;
    }
  | { behavior: 'disclose'; expanded: boolean; run: () => void; href?: never };
const topics = {
  gameSettings: [SettingsArt, 'creation', undefined],
  aimingSettings: [TargetArt, 'creation', undefined],
  boardSettings: [BoardArt, 'creation', undefined],
  courtSettings: [PaddleArt, 'creation', undefined],
  appearanceSettings: [ThemeArt, 'creation', undefined],
  controlsSettings: [SlidersArt, 'creation', undefined],
  steeringSettings: [CompassArt, 'creation', undefined],
  viewSettings: [SearchArt, 'creation', undefined],
  tableSettings: [TableArt, 'creation', undefined],
  handSettings: [HandArt, 'creation', undefined],
  gameplaySettings: [DiceArt, 'creation', undefined],
  movesSettings: [MoveArt, 'creation', undefined],
  client: [MonitorIcon, 'general', undefined],
  server: [ServerIcon, 'general', undefined],
  events: [RadioIcon, 'general', undefined],
  room: [DoorOpenIcon, 'general', undefined],
  db: [DatabaseIcon, 'general', undefined],
  lb: [ShuffleIcon, 'general', undefined],
  simulations: [FlaskConicalIcon, 'general', undefined],
  snapshots: [SaveIcon, 'general', undefined],
  commands: [SearchIcon, 'general', undefined],
  account: [ProfileArt, 'account', undefined],
  usage: [StatsArt, 'account', undefined],
  install: [DownloadArt, 'availability', undefined],
  audio: [HeadphonesArt, 'help', undefined],
  billing: [PaymentArt, 'risk', undefined],
  connectivity: [GaugeArt, 'availability', undefined],
  connected: [WifiArt, 'help', undefined],
  disconnected: [OfflineArt, 'help', undefined],
  feedback: [ChatArt, 'creation', undefined],
  about: [InfoArt, 'help', undefined],
  signOut: [LeaveArt, 'general', undefined],
  deleteAccount: [RemoveArt, 'general', 'destructive'],
  devices: [DeviceArt, 'help', undefined],
  browsers: [MonitorArt, 'help', undefined],
  recoveryCode: [KeyArt, 'general', undefined],
  notifications: [NotificationsArt, 'help', undefined],
  exportData: [ArchiveArt, 'progress', undefined],
  entitlement: [CheckArt, 'progress', undefined],
  abortMatch: [CrossArt, 'general', undefined],
  resign: [FlagArt, 'general', undefined],
  changeSides: [ExchangeArt, 'help', undefined],
  moveHistory: [NotebookArt, 'help', undefined],
  draw: [FriendsArt, 'progress', undefined],
  gameChoices: [DiceArt, 'creation', undefined],
  ratedPlay: [StarArt, 'account', undefined],
  takeBreak: [PauseArt, 'risk', undefined],
  playTogether: [FriendsArt, 'availability', undefined],
  puzzleCatalog: [PuzzleArt, 'creation', undefined],
  source: [ScrollArt, 'help', undefined],
  editDraft: [PencilArt, 'creation', undefined],
  playtests: [IdeaArt, 'risk', undefined],
  collection: [BooksArt, 'creation', undefined],
  pack: [ArchiveArt, 'help', undefined],
  solved: [CheckArt, 'progress', 'success'],
  unsolved: [CrossArt, 'failure', 'destructive'],
  gameHistory: [HistoryArt, 'creation', undefined],
  privateSetup: [LockArt, 'general', undefined],
  draftCopy: [PagesArt, 'general', undefined],
  currentDraft: [ScrollArt, 'current', undefined],
  recentSearch: [HistoryArt, 'general', undefined],
  practiceBot: [AutomationArt, 'general', undefined],
  workers: [ServerIcon, 'general', undefined],
  eventLog: [HistoryIcon, 'general', undefined],
  populationSettings: [SlidersHorizontalIcon, 'general', undefined],
  decisionReplay: [UndoArt, 'general', undefined],
  resetProgress: [UndoArt, 'general', 'destructive'],
  inspector: [CodeIcon, 'general', undefined],
  checkConnection: [WifiArt, 'availability', undefined],
  synchronize: [RefreshArt, 'help', undefined],
  configuration: [SlidersArt, 'help', undefined],
  performance: [GaugeArt, 'help', undefined],
  monitor: [GaugeIcon, 'risk', undefined],
} as const;

export type EntryTopic = keyof typeof topics;

type EntryIdentity =
  | {
      topic: EntryTopic | undefined;
      identity?: never;
      subject?: never;
    }
  | {
      topic?: never;
      identity?: JSX.Element;
      subject?: EntrySubject | undefined;
    };
type EntryProps = Common &
  EntryIdentity &
  Activation & {
    title: JSX.Element;
    description?: JSX.Element;
    value?: JSX.Element;
    valueKind?: 'timestamp' | 'details' | 'pending' | 'device' | 'progress';
    benefit?: true;
    control?: JSX.Element;
    secondaryAction?: JSX.Element;
    selected?: boolean | undefined;
    current?: boolean | undefined;
    consequence?: 'destructive' | undefined;
    disabled?: boolean | undefined;
    name?: LocalizedString | undefined;
    pressDataSet?: Tracking | undefined;
  };

function valueLines(kind: EntryProps['valueKind']): 2 | 4 | undefined {
  if (kind === 'device') return 4;
  return kind === 'details' || kind === 'timestamp' ? 2 : undefined;
}

function titleLines(props: EntryProps): 1 | 2 | undefined {
  if (props.subject === 'seat') return 1;
  return props.benefit || props.control !== undefined ? 2 : undefined;
}

/**
 * A row ends in one thing: its secondary action when it has one, otherwise
 * the chevron that says pressing it goes somewhere.
 * Use read for a record, or PreferenceToggle for a boolean preference.
 * For a destination, supply href and pass the router directly as navigate.
 * Omit navigate for native links. See diagnostics-section.tsx.
 * For open, choose or perform, use run for an unconditional action or
 * whenAvailable for a capability that may disappear. Keep independent
 * actions outside the primary target, and mark that target alone with
 * pressDataSet when a secondary action sits beside it. Use semantic-action for pending
 * operations, semantic-surface for confirmation and semantic-state for
 * loading, empty and recovery experiences.
 */
export function Entry(props: EntryProps): JSX.Element {
  const activate = () => {
    if (props.behavior !== 'visit') return props.run ?? props.whenAvailable;
    const navigate = props.navigate;
    const href = props.href;
    return navigate && (() => navigate(href));
  };
  const topic = () =>
    props.topic === undefined ? undefined : topics[props.topic];
  const plan = () =>
    entryPolicy(
      props.behavior !== 'visit' && !activate() ? 'read' : props.behavior,
      topic()?.[1] ?? props.subject ?? 'general',
      props.consequence
    );
  return (
    <MenuRow
      title={props.title}
      caption={props.description}
      captionUpdates={props.valueKind === 'progress'}
      titleLines={titleLines(props)}
      leading={
        props.topic === undefined ? (
          props.identity
        ) : (
          <Show keyed when={topic()}>
            {([Icon, , tone]) => (
              <Icon
                size={props.topic === 'checkConnection' ? 'sm' : 'md'}
                tone={tone}
              />
            )}
          </Show>
        )
      }
      iconTone={plan().iconTone}
      value={props.value}
      valueLines={valueLines(props.valueKind)}
      valueArrives={props.valueKind === 'pending'}
      tone={plan().tone}
      hideChevron={plan().hideChevron || props.secondaryAction !== undefined}
      expanded={props.expanded}
      selected={props.selected}
      current={props.current}
      href={props.href}
      onClick={activate()}
      disabled={props.disabled}
      trailing={props.control}
      accessory={props.secondaryAction}
      aria-label={props.name}
      dataSet={props.dataSet}
      pressDataSet={props.pressDataSet}
    />
  );
}

export function CollectionContext(
  props: Common & { children: JSX.Element }
): JSX.Element {
  return (
    <MenuSectionContent dataSet={props.dataSet}>
      {props.children}
    </MenuSectionContent>
  );
}

const entryTasks = {
  claimSeat: () => <UserIcon size="md" />,
  leaveSeat: () => <LogOutIcon size="md" />,
  localPlayer: () => <SmartphoneIcon size="md" />,
  openSeat: () => <DoorOpenIcon size="md" />,
  closeSeat: () => <LockIcon size="md" />,
  visit: () => <ChevronRightIcon size="md" />,
  completed: () => <CircleCheckIcon size="md" tone="success" bold />,
  create: () => <PlusIcon size="md" />,
  offerDraw: () => <CheckCheckIcon size="md" />,
  invite: () => <MenuRowActionMark icon={UserPlusIcon} />,
};

export function EntryOperation(props: {
  operation: keyof typeof entryTasks;
}): JSX.Element {
  return <>{entryTasks[props.operation]()}</>;
}

import {
  type OverflowMenuAction,
  OverflowMenuButton,
  type OverflowMenuHeader,
} from '@platform/ui-client/overflow-menu-button';
import {
  type Option,
  type OptionScope,
  optionPolicy,
  optionsPolicy,
} from './action-policy';
import { Indicator } from './semantic-status';

export type { Option };

type OptionsProps = Common & {
  readonly name: string;
  readonly actions: readonly Option[];
  readonly defaultOpen?: boolean | undefined;
  /** Notified when a press opens the choices. */
  readonly onOpen?: (() => void) | undefined;
} & (
    | {
        scope: 'account';
        account: {
          title: string;
          description?: string | undefined;
          portrait: JSX.Element;
          identity: JSX.Element;
        };
      }
    | { scope: 'notebook'; subject: string }
    | { scope: Exclude<OptionScope, 'account' | 'notebook'> }
  );

function accountMenuLine(
  value: string | undefined,
  variant: 'label' | 'caption'
) {
  if (!value?.includes('@')) return value;
  const domainStart = value.lastIndexOf('@');
  const isAddress = domainStart > 0;
  const split = isAddress ? domainStart : Math.max(0, value.length - 4);
  return (
    <P variant={variant} tone={variant === 'caption' ? 'secondary' : undefined}>
      <VisuallyHidden>{value}</VisuallyHidden>
      <span
        aria-hidden="true"
        title={value}
        dir="ltr"
        class={['flex min-w-0', { 'flex-wrap': isAddress }]}
      >
        <span class="truncate">{value.slice(0, split)}</span>
        <span class={['truncate', { 'shrink-0 max-w-full': !isAddress }]}>
          {value.slice(split)}
        </span>
      </span>
    </P>
  );
}

function describeOptions(props: OptionsProps): OverflowMenuHeader | undefined {
  if (props.scope === 'account')
    return {
      title: accountMenuLine(props.account.title, 'label'),
      subtitle: accountMenuLine(props.account.description, 'caption'),
      avatar: props.account.portrait,
    };
  if (props.scope === 'notebook') return { title: props.subject };
  return undefined;
}

function optionRows(actions: readonly Option[]): OverflowMenuAction[] {
  return actions.map((action, i) => {
    const row = optionPolicy(action, actions[i + 1]);
    if (action.task === 'connectivity')
      row.leading = <Indicator subject="connection" state={action.status} />;
    return row;
  });
}

/** Contextual tasks. The same task carries its feedback and risk treatment in every collection. */
export function Options(props: OptionsProps): JSX.Element {
  const policy = () => optionsPolicy(props.scope);
  return (
    <OverflowMenuButton
      aria-label={props.name}
      actions={optionRows(props.actions)}
      header={describeOptions(props)}
      trigger={props.scope === 'account' ? props.account.identity : undefined}
      size={policy().size}
      width={policy().width}
      icon={policy().icon}
      defaultOpen={props.defaultOpen}
      onClick={props.onOpen}
      dataSet={props.dataSet}
    />
  );
}

import {
  LiveActivityHost,
  LiveSpacePill,
  LiveSpacePillReservation,
  useActivityLocation,
  useAppFrameDockedPill,
} from '@platform/ui-client/app-bar';

/**
 * The row a `Resume` will take above the tab bar, held empty while the
 * person's live spaces are still being read, so the pill arriving later does
 * not push the screen's last controls up. It gives way to the pill, and is
 * for a phone only: a wide screen puts the pill inside the bar.
 */
export function ResumePlace(props: {
  readonly expected: boolean;
}): JSX.Element {
  const location = useActivityLocation();
  const resumeShown = useAppFrameDockedPill();
  return (
    <Show when={props.expected && location() === 'dock' && !resumeShown()}>
      <LiveSpacePillReservation />
    </Show>
  );
}

export function Resume(props: {
  status?: 'live' | 'reconnecting';
  title: string;
  detail: string;
  label: string;
  testId?: string;
  open: () => void;
}): JSX.Element {
  return (
    <LiveActivityHost
      control={(placement) => (
        <LiveSpacePill
          title={props.title}
          detail={props.detail}
          label={props.label}
          testId={props.testId}
          placement={placement}
          status={props.status}
          onOpen={props.open}
        />
      )}
    />
  );
}

const settingGroups: ReadonlyMap<string, EntryTopic> = new Map([
  ['aiming', 'aimingSettings'],
  ['board', 'boardSettings'],
  ['court', 'courtSettings'],
  ['appearance', 'appearanceSettings'],
  ['controls', 'controlsSettings'],
  ['steering', 'steeringSettings'],
  ['view', 'viewSettings'],
  ['table', 'tableSettings'],
  ['hand', 'handSettings'],
  ['gameplay', 'gameplaySettings'],
  ['moves', 'movesSettings'],
]);
export function settingTopic(group: string): EntryTopic {
  return settingGroups.get(group) ?? 'gameSettings';
}
