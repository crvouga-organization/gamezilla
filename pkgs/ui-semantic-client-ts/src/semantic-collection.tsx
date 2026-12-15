import type { LocalizedString } from '@pkgs/i18n-shared-ts/localized-string';
import {
  ActivityIcon,
  ArrowLeftRightIcon,
  BotIcon,
  CheckCheckIcon,
  CheckIcon,
  ChevronRightIcon,
  CircleCheckIcon,
  CodeIcon,
  CompassIcon,
  CopyIcon,
  CreditCardIcon,
  DatabaseIcon,
  DoorOpenIcon,
  EyeIcon,
  FeedbackIcon,
  FileIcon,
  FlagIcon,
  FlaskConicalIcon,
  Gamepad2Icon,
  GaugeIcon,
  HistoryIcon,
  InfoIcon,
  LayoutGridIcon,
  ListIcon,
  LockIcon,
  LogOutIcon,
  MonitorIcon,
  PaintbrushIcon,
  PauseIcon,
  PlusIcon,
  RadioIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  SaveIcon,
  SearchIcon,
  ServerIcon,
  SettingsIcon,
  ShuffleIcon,
  SlidersHorizontalIcon,
  SmartphoneIcon,
  SquarePenIcon,
  SquareStackIcon,
  Trash2Icon,
  UserIcon,
  UserPlusIcon,
  UsersIcon,
  WifiIcon,
  WifiOffIcon,
  XIcon,
} from '@pkgs/ui-root-client-ts/icons';
import { MenuList } from '@pkgs/ui-root-client-ts/menu-list';
import { MenuRow, MenuRowActionMark } from '@pkgs/ui-root-client-ts/menu-row';
import {
  MenuSection,
  MenuSectionContent,
} from '@pkgs/ui-root-client-ts/menu-section';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import type { Tracking } from './structure-policy';
import { type EntrySubject, entryPolicy } from './structure-policy';

export type { EntrySubject };

type Common = { dataSet?: Tracking | undefined };
type CollectionProps = Common & { children: JSX.Element } & (
    | {
        scope: 'sequence';
        title?: never;
        summary?: never;
        note?: never;
        requirement?: never;
      }
    | ({
        scope: 'topic' | 'directory';
        title?: JSX.Element;
        summary?: JSX.Element;
      } & (
        | { note?: JSX.Element; requirement?: never }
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
          footer={props.requirement ?? props.note}
          footerInside={'requirement' in props}
          ownPanel={props.scope === 'directory'}
          dataSet={props.dataSet}
        >
          {props.children}
        </MenuSection>
      }
    >
      <MenuList dataSet={props.dataSet}>{props.children}</MenuList>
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
  gameSettings: [SettingsIcon, 'creation', undefined],
  aimingSettings: [CompassIcon, 'creation', undefined],
  boardSettings: [LayoutGridIcon, 'creation', undefined],
  courtSettings: [LayoutGridIcon, 'creation', undefined],
  appearanceSettings: [PaintbrushIcon, 'creation', undefined],
  controlsSettings: [SlidersHorizontalIcon, 'creation', undefined],
  steeringSettings: [SlidersHorizontalIcon, 'creation', undefined],
  viewSettings: [EyeIcon, 'creation', undefined],
  tableSettings: [SquareStackIcon, 'creation', undefined],
  handSettings: [SquareStackIcon, 'creation', undefined],
  gameplaySettings: [Gamepad2Icon, 'creation', undefined],
  movesSettings: [Gamepad2Icon, 'creation', undefined],
  client: [MonitorIcon, 'general', undefined],
  server: [ServerIcon, 'general', undefined],
  events: [RadioIcon, 'general', undefined],
  room: [DoorOpenIcon, 'general', undefined],
  db: [DatabaseIcon, 'general', undefined],
  lb: [ShuffleIcon, 'general', undefined],
  simulations: [FlaskConicalIcon, 'general', undefined],
  snapshots: [SaveIcon, 'general', undefined],
  commands: [SearchIcon, 'general', undefined],
  account: [UserIcon, 'account', undefined],
  billing: [CreditCardIcon, 'risk', undefined],
  connectivity: [ActivityIcon, 'availability', undefined],
  connected: [WifiIcon, 'help', undefined],
  disconnected: [WifiOffIcon, 'help', undefined],
  feedback: [FeedbackIcon, 'creation', undefined],
  about: [InfoIcon, 'help', undefined],
  signOut: [LogOutIcon, 'general', undefined],
  deleteAccount: [Trash2Icon, 'general', 'destructive'],
  devices: [SmartphoneIcon, 'help', undefined],
  exportData: [DatabaseIcon, 'progress', undefined],
  entitlement: [CheckIcon, 'progress', undefined],
  abortMatch: [XIcon, 'general', undefined],
  resign: [FlagIcon, 'general', undefined],
  changeSides: [RefreshCwIcon, 'help', undefined],
  moveHistory: [ListIcon, 'help', undefined],
  draw: [ArrowLeftRightIcon, 'progress', undefined],
  gameChoices: [Gamepad2Icon, 'creation', undefined],
  ratedPlay: [GaugeIcon, 'account', undefined],
  takeBreak: [PauseIcon, 'risk', undefined],
  playTogether: [UsersIcon, 'availability', undefined],
  puzzleCatalog: [DatabaseIcon, 'creation', undefined],
  source: [FileIcon, 'help', undefined],
  editDraft: [SquarePenIcon, 'creation', undefined],
  playtests: [FlaskConicalIcon, 'risk', undefined],
  collection: [LayoutGridIcon, 'creation', undefined],
  pack: [SquareStackIcon, 'help', undefined],
  solved: [CircleCheckIcon, 'progress', 'success'],
  unsolved: [XIcon, 'failure', 'destructive'],
  gameHistory: [HistoryIcon, 'creation', undefined],
  privateSetup: [LockIcon, 'general', undefined],
  draftCopy: [CopyIcon, 'general', undefined],
  currentDraft: [CopyIcon, 'current', undefined],
  recentSearch: [HistoryIcon, 'general', undefined],
  syntheticUsers: [BotIcon, 'general', undefined],
  workers: [ServerIcon, 'general', undefined],
  eventLog: [HistoryIcon, 'general', undefined],
  populationSettings: [SlidersHorizontalIcon, 'general', undefined],
  decisionReplay: [RotateCcwIcon, 'general', undefined],
  inspector: [CodeIcon, 'general', undefined],
  checkConnection: [RefreshCwIcon, 'availability', undefined],
  synchronize: [RefreshCwIcon, 'help', undefined],
  configuration: [SlidersHorizontalIcon, 'help', undefined],
  performance: [GaugeIcon, 'help', undefined],
  monitor: [GaugeIcon, 'risk', undefined],
} as const;

type EntryIdentity =
  | {
      topic: keyof typeof topics | undefined;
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
  };

function titleLines(props: EntryProps): 2 | undefined {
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
 * actions outside the primary target. Use semantic-action for pending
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
      valueLines={
        props.valueKind === 'device'
          ? 4
          : props.valueKind === 'details' || props.valueKind === 'timestamp'
            ? 2
            : undefined
      }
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
    />
  );
}

/** A boolean preference has one visible title and one identically named switch. */
export function PreferenceToggle(
  props: Common & {
    title: LocalizedString;
    description?: JSX.Element;
    topic?: keyof typeof topics;
    value: boolean;
    change: (next: boolean) => void;
    disabled?: boolean | undefined;
    switchDataSet?: Tracking;
  }
): JSX.Element {
  return (
    <Entry
      behavior="read"
      title={props.title}
      description={props.description}
      topic={props.topic}
      control={
        <Setting
          value={props.value}
          change={props.change}
          disabled={props.disabled}
          accessibleName={props.title}
          dataSet={props.switchDataSet}
        />
      }
      dataSet={props.dataSet}
    />
  );
}

/**
 * A preference with a few named answers, as a settings row: the caption, then
 * its dropdown under it, the way the Appearance row stacks its choice. Every
 * dropdown on the page is one width: the row's text column, up to a form's
 * measure. Keeps a settings page to rows in labelled groups instead of cards
 * of fields.
 */
export function PreferenceSelection<K extends string>(
  props: Common & {
    title: LocalizedString;
    description?: JSX.Element;
    value: K;
    options: readonly { value: K; label: LocalizedString }[];
    change: (next: K) => void;
    disabled?: boolean | undefined;
    selectionDataSet?: Tracking;
  }
): JSX.Element {
  return (
    <Entry
      behavior="read"
      title={props.title}
      description={
        <Section purpose="preference">
          <Show when={props.description}>
            {(description) => (
              <Narrative purpose="annotation">{description()}</Narrative>
            )}
          </Show>
          <Section purpose="preferenceAnswer">
            <Selection<K>
              purpose="answer"
              value={props.value}
              change={props.change}
              options={props.options}
              disabled={props.disabled}
              accessibleName={props.title}
              dataSet={props.selectionDataSet}
            />
          </Section>
        </Section>
      }
      dataSet={props.dataSet}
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
} from '@pkgs/ui-root-client-ts/overflow-menu-button';
import {
  type Option,
  type OptionScope,
  optionPolicy,
  optionsPolicy,
} from './action-policy';
import { Narrative } from './semantic-content';
import { Section } from './semantic-section';
import { Selection } from './semantic-selection';
import { Indicator, Setting } from './semantic-status';

export type { Option };

type OptionsProps = Common & {
  readonly name: string;
  readonly actions: readonly Option[];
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

function describeOptions(props: OptionsProps): OverflowMenuHeader | undefined {
  if (props.scope === 'account')
    return {
      title: props.account.title,
      subtitle: props.account.description,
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
      dataSet={props.dataSet}
    />
  );
}

import {
  LiveActivityHost,
  LiveSpacePill,
} from '@pkgs/ui-root-client-ts/app-bar';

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

const settingGroups: ReadonlyMap<string, keyof typeof topics> = new Map([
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
export function settingTopic(group: string): keyof typeof topics {
  return settingGroups.get(group) ?? 'gameSettings';
}

import {
  HistoryStore,
  type HistoryStoreOptions,
} from '@pkgs/ui-root-shared-ts/history-store';
export type RecentTasks = Pick<
  HistoryStore,
  'getSnapshot' | 'getIds' | 'subscribe' | 'touch'
>;
export function recentTasks(
  kv: HistoryStoreOptions['kv'],
  storageKey: NonNullable<HistoryStoreOptions['storageKey']>
): RecentTasks {
  const recent = new HistoryStore({ kv, storageKey, limit: 8 });
  void recent.hydrate();
  return recent;
}
