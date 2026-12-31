import type { PullRequest, Run, WorkItem } from './overview';

export const PAGES = [
  'overview',
  'board',
  'pull-requests',
  'work-items',
  'runs',
  'settings',
] as const;
export type PageId = (typeof PAGES)[number];

export const REFRESH_CHOICES = [15_000, 30_000, 60_000, 0] as const;
export type RefreshMs = (typeof REFRESH_CHOICES)[number];

export type Inspected =
  | {
      readonly kind: 'work-item';
      readonly list: 'queue' | 'triage';
      readonly item: WorkItem;
    }
  | { readonly kind: 'pull-request'; readonly item: PullRequest }
  | { readonly kind: 'run'; readonly item: Run };

export type Confirmation = {
  readonly title: string;
  readonly description: string;
  readonly confirmLabel: string;
  readonly tone: 'danger' | 'accent';
  readonly action: string;
  readonly input: Readonly<Record<string, unknown>>;
  readonly done: string;
};

export type ActivityEntry = {
  readonly id: number;
  readonly at: string;
  readonly label: string;
  readonly detail: string;
  readonly ok: boolean;
};

export function pageOf(hash: string): PageId {
  const wanted = hash.replace(/^#/, '');
  return PAGES.find((page) => page === wanted) ?? 'overview';
}
