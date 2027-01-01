import type { IconComponent } from '@platform/ui-client/create-icon';
import {
  ActivityIcon,
  BotIcon,
  CheckCheckIcon,
  CheckIcon,
  CircleCheckIcon,
  DoorOpenIcon,
  FlagIcon,
  HouseIcon,
  LightbulbIcon,
  LogOutIcon,
  MoonIcon,
  PlayIcon,
  PowerIcon,
  SquarePenIcon,
  UndoIcon,
  UserPlusIcon,
  XIcon,
} from '@platform/ui-client/icons';
import {
  CheckerboardArt,
  DiceArt,
  PawnsArt,
  RefreshArt,
} from '@platform/ui-client/illustration';
import { InlineVirtualList } from '@platform/ui-client/inline-virtual-list';
import {
  Timeline,
  TimelineDayHeading,
  TimelineEntry,
  type TimelineTone,
} from '@platform/ui-client/list';
import type { JSX } from '@solidjs/web';
import { createMemo } from 'solid-js';
import {
  createRowReuse,
  type Group,
  historyRows,
  type RecordRow,
  recordPlan,
} from './history-policy';

const personal = {
  lesson: CircleCheckIcon,
  puzzle: LightbulbIcon,
  publication: SquarePenIcon,
  match: CheckerboardArt,
  friendship: UserPlusIcon,
  space: HouseIcon,
  space_joined: DoorOpenIcon,
  joined: FlagIcon,
} satisfies Record<string, IconComponent>;
const events = {
  arrived: { icon: DoorOpenIcon, tone: 'success' },
  left: { icon: LogOutIcon, tone: 'warning' },
  removed: { icon: LogOutIcon, tone: 'warning' },
  away: { icon: MoonIcon, tone: 'neutral' },
  back: { icon: ActivityIcon, tone: 'neutral' },
  renamed: { icon: SquarePenIcon, tone: 'info' },
  stopped: { icon: PowerIcon, tone: 'warning' },
  cleared: { icon: CheckerboardArt, tone: 'neutral' },
  chose: { icon: DiceArt, tone: 'brand' },
  'bot-game': { icon: BotIcon, tone: 'brand' },
  created: { icon: DiceArt, tone: 'brand' },
  invited: { icon: UserPlusIcon, tone: 'info' },
  seated: { icon: UserPlusIcon, tone: 'neutral' },
  ready: { icon: CheckIcon, tone: 'neutral' },
  unready: { icon: XIcon, tone: 'neutral' },
  started: { icon: PlayIcon, tone: 'success' },
  moved: { icon: PawnsArt, tone: 'neutral' },
  takeback: { icon: UndoIcon, tone: 'neutral' },
  'offered-draw': { icon: CheckCheckIcon, tone: 'neutral' },
  'offered-rematch': { icon: RefreshArt, tone: 'info' },
  'declined-invitation': { icon: XIcon, tone: 'neutral' },
  'declined-rematch': { icon: XIcon, tone: 'neutral' },
  draw: { icon: CheckCheckIcon, tone: 'neutral' },
  finished: { icon: FlagIcon, tone: 'neutral' },
  won: { icon: FlagIcon, tone: 'success' },
  cancelled: { icon: XIcon, tone: 'warning' },
  unknown: { icon: ActivityIcon, tone: 'neutral' },
} satisfies Record<string, { icon: IconComponent; tone: TimelineTone }>;

export type SpaceEvent = keyof typeof events;
export type SpaceRecord = {
  readonly id: string;
  readonly event: SpaceEvent;
  readonly text: string;
  readonly time: string;
};
export type SpaceDay = {
  readonly key: string;
  readonly label: string;
  readonly rows: readonly SpaceRecord[];
};

type Cluster = {
  readonly key: string;
  readonly lead: { readonly kind: keyof typeof personal };
};
type HistoryProps<T extends Cluster> = {
  readonly label: string;
  readonly testId?: string;
} & (
  | { readonly source: 'space'; readonly days: readonly SpaceDay[] }
  | {
      readonly source: 'person';
      readonly days: readonly Group<T>[];
      readonly time: (item: T) => string;
      readonly describe: (item: T) => JSX.Element;
      readonly identify: (item: T) => string;
    }
);

function renderRecord<T extends Cluster>(
  props: HistoryProps<T>,
  row: RecordRow<T | SpaceRecord>
): JSX.Element {
  if (row.kind === 'day')
    return (
      <TimelineDayHeading
        label={row.label || undefined}
        leading={row.leading}
      />
    );
  const item = row.item;
  if ('event' in item) {
    const policy = events[item.event];
    return (
      <TimelineEntry
        icon={policy.icon}
        tone={policy.tone}
        timestamp={item.time || undefined}
        place={row.place}
      >
        {item.text}
      </TimelineEntry>
    );
  }
  if (props.source !== 'person') return null;
  return (
    <TimelineEntry
      icon={personal[item.lead.kind]}
      timestamp={props.time(item) || undefined}
      place={row.place}
      dataSet={{ testid: props.identify(item) }}
    >
      {props.describe(item)}
    </TimelineEntry>
  );
}

/** Grouped activity. Growing histories retain existing records and only mount the visible range. */
export function History<T extends Cluster>(
  props: HistoryProps<T>
): JSX.Element {
  const reuse = createRowReuse<T>();
  const rows = createMemo<readonly RecordRow<T | SpaceRecord>[]>(() =>
    props.source === 'person'
      ? reuse(historyRows(props.days, (item) => item.key))
      : historyRows(
          props.days.map((day) => ({
            key: day.key,
            dateLabel: day.label,
            clusters: day.rows,
          })),
          (item) => item.id
        )
  );
  const estimates = createMemo(() => {
    const plan = recordPlan(props.source);
    const list = rows();
    return (index: number) => {
      const row = list[index];
      return row?.kind === 'day'
        ? row.leading
          ? plan.first
          : plan.day
        : plan.entry;
    };
  });
  return (
    <Timeline
      label={props.label}
      density={recordPlan(props.source).density}
      dataSet={
        props.testId === undefined ? undefined : { testid: props.testId }
      }
    >
      <InlineVirtualList
        items={rows()}
        keyExtractor={(row) => row.key}
        estimateSize={estimates()}
        renderItem={(row) => renderRecord(props, row)}
      />
    </Timeline>
  );
}
