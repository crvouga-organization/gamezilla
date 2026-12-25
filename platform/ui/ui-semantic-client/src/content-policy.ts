import type { HeadingProps } from '@platform/ui-client/heading';
import type { LayoutMode } from '@platform/ui-client/layout-props';
import type { TextProps } from '@platform/ui-client/text';
import type { ColorTone } from '@platform/ui-shared/token-names';

type ContentTreatment = Pick<
  TextProps,
  | 'variant'
  | 'align'
  | 'lines'
  | 'holds'
  | 'numeral'
  | 'tone'
  | 'wrap'
  | 'selectable'
  | 'capitalize'
>;

const copy = {
  body: { variant: 'body' },
  explanation: { variant: 'body', tone: 'secondary' },
  instruction: { variant: 'label' },
  label: { variant: 'label' },
  recordName: { variant: 'inherit', lines: 1 },
  citation: { variant: 'inherit' },
  name: { variant: 'inherit', wrap: 'break' },
  subscription: { variant: 'inherit', capitalize: true },
  navigation: { variant: 'caption', tone: 'secondary', wrap: 'nowrap' },
  annotation: { variant: 'caption' },
  metadata: { variant: 'caption', tone: 'secondary' },
  summary: { variant: 'caption', lines: 2 },
  description: { variant: 'caption', tone: 'secondary', lines: 2 },
  byline: { variant: 'caption', lines: 1 },
  identifier: { variant: 'mono' },
  command: { variant: 'mono', lines: 1 },
  diagnostic: { variant: 'mono', wrap: 'break', selectable: true },
  incident: {
    variant: 'caption',
    wrap: 'break',
    align: 'center',
    selectable: true,
  },
  cause: { variant: 'inherit', tone: 'inherit', selectable: true },
  agent: { variant: 'inherit', lines: 6, wrap: 'break', selectable: true },
  item: { variant: 'rowTitle', lines: 1 },
  listing: { variant: 'rowTitle', lines: 2 },
  record: { variant: 'rowTitle', wrap: 'break' },
  participant: { variant: 'body', lines: 1 },
  outcome: { variant: 'label', lines: 1 },
  notification: { variant: 'body', lines: 3 },
  reminder: { variant: 'label', lines: 2 },
  conclusion: { variant: 'label', align: 'center' },
  overview: { variant: 'body', tone: 'secondary', align: 'center' },
  spaceIdentity: {
    variant: 'body',
    tone: 'secondary',
    align: 'center',
    holds: 2,
  },
  objective: { variant: 'body', align: 'center' },
  guidance: { variant: 'caption', align: 'center' },
  setup: { variant: 'caption', align: 'center', holds: 3 },
  turn: { variant: 'caption', align: 'center', lines: 2 },
  attempt: { variant: 'label', lines: 3 },
  detail: { variant: 'caption' },
  measurement: { variant: 'caption', numeral: true },
  value: { variant: 'label', numeral: true },
  reference: { variant: 'inherit', numeral: true },
  statistic: { variant: 'stat', numeral: true },
  price: { variant: 'label', numeral: true },
  clock: { variant: 'body', numeral: true },
  range: { variant: 'caption', numeral: true },
  sequence: {
    variant: 'label',
    tone: 'secondary',
    numeral: true,
    wrap: 'nowrap',
  },
  result: { variant: 'label', numeral: true, lines: 1 },
  distance: { variant: 'caption', align: 'center' },
} as const satisfies Record<string, ContentTreatment>;

export type ContentPurpose = keyof typeof copy;
export type Significance =
  | 'success'
  | 'failure'
  | 'warning'
  | 'information'
  | 'active'
  | 'reward'
  | 'inactive';
const significance = {
  success: 'success',
  failure: 'destructive',
  warning: 'warning',
  information: 'info',
  active: 'tint',
  reward: 'reward',
  inactive: 'secondary',
} as const satisfies Record<Significance, ColorTone>;

export function copyPolicy(purpose: ContentPurpose): ContentTreatment {
  return copy[purpose];
}

export function significancePolicy(
  meaning: Significance | undefined,
  purpose: ContentPurpose,
  update?: 'event' | 'urgent'
): ColorTone | undefined {
  if (meaning) return significance[meaning];
  if (update && purpose === 'annotation') return 'default';
  return copyPolicy(purpose).tone;
}

export function changeMeaning(movement: {
  delta: number;
  counted?: boolean;
  failed?: boolean;
}): Significance {
  if (movement.counted === false || movement.delta === 0) return 'inactive';
  if (movement.delta < 0) return 'failure';
  return movement.failed ? 'inactive' : 'success';
}

export type Outline = Pick<
  HeadingProps,
  'size' | 'tone' | 'lines' | 'align' | 'numeral'
> & {
  outline: 'place' | 'part';
};
const outline = {
  page: { outline: 'place' },
  recovery: { outline: 'place', size: 'heading', align: 'center' },
  topic: { outline: 'part' },
  device: { outline: 'part', lines: 2 },
  section: { outline: 'part', size: 'sectionLabel' },
  subgroup: { outline: 'part', size: 'sectionLabel', tone: 'secondary' },
  destination: { outline: 'part', size: 'title', align: 'center' },
  rating: { outline: 'part', size: 'title', numeral: true },
  standing: { outline: 'part', size: 'label', numeral: true },
  score: { outline: 'part', size: 'displayXl', numeral: true },
  selection: { outline: 'part', size: 'label' },
} as const satisfies Record<string, Outline>;

export type HeadingPurpose = keyof typeof outline;
export function headingPolicy(
  purpose: HeadingPurpose | 'identity',
  nameLength: number
): Outline {
  if (purpose === 'identity')
    return {
      outline: 'part',
      size: nameLength > 16 ? 'heading' : 'title',
      align: 'start',
    };
  return outline[purpose];
}

const portraits = {
  account: 'sm',
  owner: 'md',
  directory: 'md',
  candidate: 'md',
  player: 'md',
  seat: 'sm',
  result: 'lg',
  host: 'xs',
  profile: 'xl',
  invitation: 'lg',
  opponent: 'lg',
  editor: '2xl',
  variantChoice: 'sm',
  requester: 'md',
  observer: 'md',
  roster: 'sm',
  automation: 'lg',
  notification: 'md',
  participant: 'xs',
  invitationGuest: 'md',
  friend: 'sm',
} as const;

export type PortraitPurpose = keyof typeof portraits;

export function portraitPolicy(purpose: PortraitPurpose) {
  return portraits[purpose];
}

const audiences = {
  'active-friends': { purpose: 'participant', limit: 3 },
  friends: { purpose: 'friend', limit: 4 },
  'space-invitation': { purpose: 'invitationGuest', limit: 5 },
  'space-discovery': { purpose: 'participant', limit: 5 },
  'space-members': { purpose: 'participant', limit: 6 },
  'space-summary': { purpose: 'participant', limit: 3 },
} as const satisfies Record<
  string,
  { purpose: PortraitPurpose; limit: number }
>;

export type Audience = keyof typeof audiences;
export function peoplePolicy(audience: Audience) {
  return audiences[audience];
}

export type DetailPurpose =
  | 'help'
  | 'diagnostics'
  | 'archive'
  | 'reference'
  | 'configuration'
  | 'alternatives';

export function detailPlan(purpose: DetailPurpose, layout: LayoutMode) {
  switch (purpose) {
    case 'help':
      return {
        task: false,
        initiallyOpen: false,
        presentation:
          layout === 'wide' ? ('modal' as const) : ('responsive' as const),
      };
    case 'configuration':
      return { task: true, initiallyOpen: layout === 'wide' };
    case 'alternatives':
      return { task: true, initiallyOpen: false };
    case 'diagnostics':
    case 'archive':
    case 'reference':
      return { task: false, initiallyOpen: false };
  }
}

export function messagePlan(
  mode: 'compact' | 'wide',
  hasReply: boolean,
  unread: boolean,
  expired: boolean
) {
  return {
    unread: unread && !expired,
    separateReplies: mode === 'compact',
    dateWithReply: mode === 'compact' && hasReply,
  };
}

import { getLayoutMode } from '@platform/ui-client/layout-props';
import type { ToastPlacement } from '@platform/ui-client/toast-stack';
import type { BreakpointName } from '@platform/ui-shared/breakpoints';

export type AlertScope =
  | 'page'
  | 'task'
  | 'turn'
  | 'session'
  | 'prerequisite'
  | 'initial-blocker'
  | 'play';
export type AlertLifetime = 'event' | 'condition';
const placement = {
  prerequisite: 'bottom',
  page: 'bottom',
  task: 'dialog',
  turn: 'above-commands',
  session: 'above-actions',
  play: 'top',
  'initial-blocker': 'above-actions',
} as const satisfies Record<AlertScope, ToastPlacement>;

export function alertPolicy(
  scope: AlertScope,
  lifetime: AlertLifetime,
  viewport: BreakpointName | undefined
) {
  const layout = getLayoutMode(viewport ?? 'desktop');
  const reserve = scope === 'initial-blocker' && layout === 'compact';
  return {
    inline:
      (scope === 'prerequisite' && viewport === 'mobile') ||
      (scope === 'page' && lifetime === 'condition' && layout === 'wide'),
    placement: reserve ? 'top' : placement[scope],
    persistent: lifetime === 'condition',
    reserve,
  } as const;
}

export type ContentScope = 'page' | 'section' | 'item' | 'document';
export function statePolicy(scope: ContentScope) {
  return {
    variant: scope === 'section' || scope === 'item' ? 'compact' : 'fill',
    align: scope === 'document' ? 'start' : 'center',
    size: scope === 'item' ? 'sm' : undefined,
  } as const;
}
