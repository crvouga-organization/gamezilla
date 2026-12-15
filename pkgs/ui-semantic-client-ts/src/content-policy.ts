import type { HeadingProps } from '@pkgs/ui-root-client-ts/heading';
import type { LayoutMode } from '@pkgs/ui-root-client-ts/layout-props';
import type { TextProps } from '@pkgs/ui-root-client-ts/text';
import type { ColorTone } from '@pkgs/ui-root-shared-ts/token-names';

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
  instruction: { variant: 'bodyBold' },
  label: { variant: 'label' },
  recordName: { variant: 'inherit', lines: 1 },
  citation: { variant: 'inherit' },
  name: { variant: 'inherit', wrap: 'break' },
  subscription: { variant: 'inherit', capitalize: true },
  navigation: { variant: 'caption', tone: 'secondary', wrap: 'nowrap' },
  annotation: { variant: 'caption' },
  refusedMove: { variant: 'caption' },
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
  conclusion: { variant: 'bodyBold', align: 'center' },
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
  attempt: { variant: 'bodyBold', lines: 3 },
  detail: { variant: 'footnote' },
  measurement: { variant: 'footnote', numeral: true },
  value: { variant: 'label', numeral: true },
  reference: { variant: 'inherit', numeral: true },
  statistic: { variant: 'stat', numeral: true },
  price: { variant: 'bodyBold', numeral: true },
  clock: { variant: 'body', numeral: true },
  range: { variant: 'caption', numeral: true },
  sequence: {
    variant: 'label',
    tone: 'secondary',
    numeral: true,
    wrap: 'nowrap',
  },
  result: { variant: 'bodyBold', numeral: true, lines: 1 },
  distance: { variant: 'footnote', align: 'center' },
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
  if (update && (purpose === 'annotation' || purpose === 'refusedMove'))
    return 'default';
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

type Outline = Pick<
  HeadingProps,
  'size' | 'tone' | 'lines' | 'align' | 'numeral'
> & { level: 1 | 2 | 3 };
const outline = {
  page: { level: 1 },
  recovery: { level: 1, align: 'center' },
  topic: { level: 2 },
  device: { level: 2, lines: 2 },
  section: { level: 2, size: 'subtitle' },
  stage: { level: 2, size: 'label' },
  group: { level: 2, size: 'label', tone: 'secondary' },
  subgroup: { level: 3, size: 'label', tone: 'secondary' },
  item: { level: 3, size: 'label' },
  destination: { level: 2, size: 'title', align: 'center' },
  rating: { level: 2, size: 'title', numeral: true },
  standing: { level: 3, size: 'label', numeral: true },
  score: { level: 3, size: 'displayXl', numeral: true },
  selection: { level: 2, size: 'navigationTitle' },
  listing: { level: 2, size: 'subtitle', lines: 1 },
} as const satisfies Record<string, Outline>;

export type HeadingPurpose = keyof typeof outline;
export function headingPolicy(
  purpose: HeadingPurpose | 'identity',
  nameLength: number
): Outline {
  if (purpose === 'identity')
    return {
      level: 2,
      size: nameLength > 16 ? 'subtitle' : 'title',
      align: 'start',
    };
  return outline[purpose];
}

const portraits = {
  account: 'sm',
  owner: 'md',
  directory: 'md',
  candidate: 'sm',
  player: 'md',
  seat: 'sm',
  result: 'lg',
  host: 'xs',
  profile: 'xl',
  invitation: 'lg',
  opponent: 'lg',
  editor: '2xl',
  variantChoice: 'sm',
  requester: 'sm',
  observer: 'sm',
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
  | 'diagnostics'
  | 'archive'
  | 'reference'
  | 'configuration'
  | 'alternatives';

export function detailPlan(purpose: DetailPurpose, layout: LayoutMode) {
  switch (purpose) {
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

import { getLayoutMode } from '@pkgs/ui-root-client-ts/layout-props';
import type { ToastPlacement } from '@pkgs/ui-root-client-ts/toast-stack';
import type { BreakpointName } from '@pkgs/ui-root-shared-ts/breakpoints';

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
    inline: scope === 'prerequisite' && viewport === 'mobile',
    placement: reserve ? 'top' : placement[scope],
    persistent: lifetime === 'condition',
    reserve,
  } as const;
}

export type ContentScope =
  | 'directory'
  | 'page'
  | 'section'
  | 'item'
  | 'document';
export function statePolicy(scope: ContentScope) {
  return {
    variant: scope === 'section' || scope === 'item' ? 'compact' : 'fill',
    align: scope === 'document' ? 'start' : 'center',
    size: scope === 'item' ? 'sm' : undefined,
  } as const;
}
