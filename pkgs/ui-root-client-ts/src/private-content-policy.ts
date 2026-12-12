import type { ColorTone } from '@pkgs/ui-root-shared-ts/token-names';
import type { HeadingProps } from './heading/index';
import type { TextProps } from './text/index';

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
  conclusion: { variant: 'bodyBold', align: 'center' },
  overview: { variant: 'body', tone: 'secondary', align: 'center' },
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
  purpose: ContentPurpose
): ColorTone | undefined {
  return meaning ? significance[meaning] : copyPolicy(purpose).tone;
}

export function changeMeaning(
  delta: number,
  counted: boolean,
  failed: boolean
): Significance {
  if (!counted || delta === 0) return 'inactive';
  if (delta < 0) return 'failure';
  return failed ? 'inactive' : 'success';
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
