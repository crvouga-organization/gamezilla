import type { GridProps } from '@platform/ui-client/grid';
import type {
  LayoutHostProps,
  LayoutProps,
  PaintProps,
} from '@platform/ui-client/layout-host';
import type { MenuRowIconTone } from '@platform/ui-client/menu-row';
import type { ScrollViewProps } from '@platform/ui-client/scroll-view';
import type { ObservationData } from '@platform/ui-shared/component-id';
import { recipes } from './section-recipes';

export type Tracking = ObservationData & {
  readonly style?: never;
  readonly class?: never;
  readonly variant?: never;
  readonly color?: never;
  readonly tone?: never;
  readonly theme?: never;
  readonly size?: never;
  readonly position?: never;
};

const prose = {
  groups: false,
  measure: 'prose',
  title: 'header',
  refreshable: false,
} as const;
const directory = {
  groups: false,
  measure: 'list',
  title: 'header',
  refreshable: true,
} as const;
const pages = {
  settings: {
    groups: true,
    measure: 'menu',
    title: 'header',
    refreshable: true,
  },
  workbench: {
    groups: false,
    measure: 'full',
    title: 'header',
    independent: true,
    refreshable: false,
  },
  missing: {
    groups: false,
    measure: 'full',
    title: 'content',
    independent: true,
    refreshable: false,
  },
  editor: {
    groups: false,
    measure: 'prose',
    title: 'header',
    refreshable: false,
  },
  unavailable: {
    groups: false,
    measure: 'full',
    title: 'content',
    refreshable: true,
  },
  directory,
  arriving: directory,
  history: directory,
  profile: directory,
  invitation: { ...prose, refreshable: true },
  document: prose,
} as const;
export type PagePurpose = keyof typeof pages;

export function pagePlan(purpose: PagePurpose) {
  return pages[purpose];
}

export type EntrySubject =
  | 'seat'
  | 'account'
  | 'creation'
  | 'availability'
  | 'help'
  | 'risk'
  | 'progress'
  | 'failure'
  | 'current'
  | 'general';
const subjects = {
  seat: 'neutral',
  account: 'brand',
  creation: 'brand',
  availability: 'success',
  help: 'info',
  risk: 'warning',
  progress: 'success',
  failure: 'danger',
  current: 'brand',
  general: 'neutral',
} as const satisfies Record<EntrySubject, MenuRowIconTone>;
export type EntryBehavior =
  | 'read'
  | 'visit'
  | 'open'
  | 'perform'
  | 'choose'
  | 'disclose';

export function entryPolicy(
  behavior: EntryBehavior,
  subject: EntrySubject,
  consequence: 'destructive' | undefined
) {
  return {
    iconTone: consequence === 'destructive' ? 'danger' : subjects[subject],
    hideChevron:
      behavior === 'perform' || behavior === 'choose' || behavior === 'read',
    tone: consequence === 'destructive' ? 'destructive' : 'default',
  } as const;
}

export type SectionPlan = LayoutProps &
  PaintProps & { direction: LayoutHostProps['direction'] };

const workspaceSections = {
  session: {
    direction: 'horizontal',
    justify: 'center',
    gap: 'sm',
    align: 'center',
  },
  switcher: {
    direction: 'horizontal',
    align: 'center',
    gap: 'md',
    minHeight: 'row',
    dataSet: { 'activity-switcher': '' },
  },
  switchActions: { direction: 'vertical', paddingEnd: 'lg' },
  sessionTitle: {
    direction: 'horizontal',
    grow: true,
    align: 'center',
    gap: 'md',
  },
  resource: { direction: 'vertical', kind: 'panel', grow: true },
  guests: {
    direction: 'horizontal',
    wrap: true,
    align: 'center',
    justify: 'between',
    gap: 'xs',
  },
  resourceLink: {
    direction: 'horizontal',
    align: 'center',
    width: 'full',
    grow: true,
  },
  resourceIdentity: {
    direction: 'horizontal',
    padding: 'lg',
    gap: 'md',
    align: 'center',
  },
  connection: {
    direction: 'vertical',
    gap: 'sm',
    paddingX: 'md',
    paddingY: 'sm',
    justify: 'center',
  },
  invitation: {
    direction: 'vertical',
    gap: 'lg',
    align: 'center',
    paddingY: 'md',
  },
  recoveryActions: {
    direction: 'horizontal',
    gap: 'sm',
    width: 'full',
    maxWidth: 'form',
    self: 'center',
  },
  problem: { direction: 'vertical', width: 'full' },
  remedies: { direction: 'vertical', width: 'full', paddingTop: 'md' },
  membership: {
    direction: 'horizontal',
    align: 'center',
    gap: 'md',
    paddingX: 'lg',
    paddingY: 'sm',
    minHeight: 'row',
  },
  archive: { direction: 'vertical', gap: 'lg', paddingX: 'lg', paddingY: 'lg' },
  configuration: { direction: 'vertical', padding: 'lg', gap: 'lg' },
  simultaneousSessions: { direction: 'vertical', grow: true },
  preview: { direction: 'vertical', padding: 'md', gap: 'md' },
  progressReport: { direction: 'vertical', padding: 'lg', maxWidth: 'form' },
  inspector: { direction: 'vertical', padding: 'lg' },
  statechart: { direction: 'horizontal', gap: 'md' },
  application: { direction: 'vertical', kind: 'canvas', grow: true },
  gateway: {
    direction: 'vertical',
    kind: 'canvas',
    grow: true,
    align: 'center',
    justify: 'center',
    padding: 'lg',
  },
  property: {
    direction: 'horizontal',
    align: 'center',
    gap: 'sm',
    paddingY: 'xs',
  },
  propertyName: { direction: 'horizontal', grow: true },
  executable: {
    kind: 'panel',
    direction: 'horizontal',
    align: 'center',
    gap: 'md',
    padding: 'md',
  },
  unavailable: { direction: 'vertical', grow: true, padding: 'sm' },
  window: {
    direction: 'vertical',
    kind: 'canvas',
    grow: true,
    overflow: 'hidden',
  },
  tool: {
    direction: 'vertical',
    kind: 'panel',
    grow: true,
    overflow: 'hidden',
  },
  query: { direction: 'vertical', paddingX: 'sm', paddingBottom: 'sm' },
  queryActions: {
    direction: 'horizontal',
    wrap: true,
    align: 'center',
    gap: 'xs',
    paddingX: 'sm',
  },
  queryResult: {
    direction: 'vertical',
    gap: 'xs',
    paddingX: 'sm',
    paddingBottom: 'sm',
  },
  index: { direction: 'vertical', paddingX: 'xs' },
  notebook: {
    direction: 'vertical',
    kind: 'canvas',
    grow: true,
    padding: '2xl',
    gap: 'sm',
  },
  schema: { direction: 'vertical', paddingStart: 'md', gap: 'xs' },
  orderedTasks: { ...recipes.chapter, dataSet: { 'waits-in-order': '' } },
  tabViewport: { ...recipes.workspace, dataSet: { 'tab-viewport': '' } },
  reviewFindings: { ...recipes.unit, dataSet: { 'companion-figures': 'true' } },
  resultTopics: { ...recipes.commands, dataSet: { 'puzzle-topics': 'true' } },
  replaySummary: recipes.activity,
} as const satisfies Record<string, SectionPlan> &
  Partial<Record<keyof typeof recipes, never>>;

const sections = { ...workspaceSections, ...recipes };
export type SectionPurpose = keyof typeof sections;
export function sectionPlan(purpose: SectionPurpose): SectionPlan {
  return sections[purpose];
}

const fittedRelationships = {
  statistics: { gap: 'sm' },
  totals: { gap: 'md' },
} as const satisfies Record<string, Pick<GridProps, 'gap'>>;

const relationships = {
  catalog: { columns: { base: 1, md: 2 }, gap: 'sm' },
  observer: { columns: { base: 1, lg: 2 }, gap: 'xl', align: 'start' },
  settings: { columns: { base: 1, lg: 2 }, align: 'start', gap: 'lg' },
  attributes: { columns: 1, align: 'start', gap: 'md' },
  address: { columns: 2, gap: 'sm' },
  presets: { columns: 3, gap: 'sm' },
  author: { columns: { base: 1, md: 2 }, align: 'start', gap: 'lg' },
  spaces: { columns: 2, gap: 'md' },
} as const satisfies Record<string, GridProps>;

export type Relationship =
  | keyof typeof relationships
  | keyof typeof fittedRelationships;
export type RelatedPlan =
  | (GridProps & { fit?: never })
  | (Pick<GridProps, 'gap'> & { fit: true; columns?: never; align?: never });
function fitsContent(
  relationship: Relationship
): relationship is keyof typeof fittedRelationships {
  return relationship in fittedRelationships;
}

export function relatedPlan(relationship: Relationship): RelatedPlan {
  if (fitsContent(relationship))
    return { ...fittedRelationships[relationship], fit: true };
  return relationships[relationship];
}

export type SectionContext =
  | {
      purpose: 'decisions' | 'decision' | 'answers' | 'snapshot';
      scope: 'item' | 'task';
    }
  | { purpose: 'stepTitle' | 'groupTitle'; first: boolean | undefined }
  | { purpose: 'delta'; rated: boolean }
  | { purpose: 'move'; current: boolean }
  | { purpose: 'view'; active: boolean }
  | { purpose: 'lesson'; unavailable: boolean }
  | { purpose: 'invitation'; open: boolean };

function headingSpace(first: boolean | undefined, purpose: SectionPurpose) {
  if (first) return 'none';
  return purpose === 'stepTitle' ? 'xl' : 'lg';
}

function actionPlan(
  plan: SectionPlan,
  scope: 'item' | 'task',
  purpose: SectionPurpose
): SectionPlan {
  if (purpose === 'decisions')
    return { ...plan, self: scope === 'item' ? undefined : 'stretch' };
  if (purpose === 'answers') return { ...plan, wrap: scope === 'task' };
  return { ...plan, grow: scope === 'task' };
}
export function contextualPlan(context: SectionContext): SectionPlan {
  const plan = sectionPlan(context.purpose);
  if ('scope' in context)
    return actionPlan(plan, context.scope, context.purpose);
  return statePlan(context, plan);
}
function statePlan(
  context: Exclude<SectionContext, { scope: string }>,
  plan: SectionPlan
): SectionPlan {
  switch (context.purpose) {
    case 'groupTitle':
    case 'stepTitle':
      return {
        ...plan,
        paddingTop: headingSpace(context.first, context.purpose),
      };
    case 'delta':
      return { ...plan, shrink: !context.rated };
    case 'move':
      return { ...plan, selected: context.current };
    case 'view':
      return { ...plan, hidden: !context.active };
    case 'lesson':
      return { ...plan, inert: context.unavailable };
    case 'invitation':
      return { ...plan, minHeight: context.open ? 'invitation' : undefined };
  }
}

export function adaptiveSection(
  purpose: SectionPurpose,
  mode: 'wide' | 'compact'
): SectionPlan {
  const plan = sectionPlan(purpose);
  if (purpose === 'simultaneousSessions' && mode === 'wide')
    return { ...plan, direction: 'horizontal' };
  if (purpose === 'notification')
    return { ...plan, align: mode === 'wide' ? 'center' : 'start' };
  if (purpose === 'followUp')
    return mode === 'wide' ? { ...plan, paddingTop: undefined } : plan;
  if (purpose === 'puzzleSession' && mode === 'wide')
    return { ...plan, maxWidth: 'prose' };
  return plan;
}

export type ActivityPurpose = 'task' | 'records' | 'catalogue' | 'report';

export function activityMeasure(purpose: ActivityPurpose) {
  return purpose === 'records' ? 'list' : 'menu';
}

export function directoryPlan(
  mode: 'compact' | 'wide',
  actionsMayChange: boolean
) {
  return {
    inlineRequests: mode === 'compact',
    localCreation: mode === 'compact',
    reserveActions: actionsMayChange,
  };
}

const regions = {
  diagnostics: { maxHeight: 'sm', flushEdge: false, role: 'region' },
  recovery: { grow: true, flushEdge: false },
  moves: { horizontal: true, hideScrollbar: true, role: 'group' },
  candidates: {
    maxHeight: 'md',
    holdHeight: true,
    role: 'region',
    flushEdge: false,
  },
  switcher: { maxHeight: 'lg' },
  workspace: {
    grow: true,
    padding: 'md',
    gap: 'lg',
    measure: 'menu',
    measureAlign: 'center',
  },
  preparation: { grow: true, paddingX: 'lg', paddingY: 'sm' },
  commands: { grow: true, padding: 'md', gap: 'md' },
  inspection: { grow: true, padding: 'md', gap: 'lg' },
  boardEditor: { grow: true, kind: 'canvas', gap: 'sm' },
  levelEditor: {
    grow: true,
    kind: 'canvas',
    gap: 'sm',
    paddingX: { base: 'md', md: 'none' },
  },
  log: { grow: true, kind: 'canvas', paddingX: 'sm' },
  topics: { grow: true, padding: 'md' },
  results: { maxHeight: 'md' },
  notebook: {
    grow: true,
    kind: 'canvas',
    gap: 'md',
    padding: 'sm',
    flushEdge: false,
  },
  schema: { maxHeight: 'sm', gap: 'sm', paddingEnd: 'sm' },
} as const satisfies Record<string, ScrollViewProps>;

export type RegionPurpose = keyof typeof regions;
export function regionPlan(purpose: RegionPurpose): ScrollViewProps {
  return regions[purpose];
}

const listings = {
  search: { fill: true, gap: 'xl', paddingBottom: 'xl' },
} as const satisfies Record<string, ScrollViewProps>;
export type ListingPurpose = keyof typeof listings;
export function listingPlan(purpose: ListingPurpose): ScrollViewProps {
  return listings[purpose];
}
