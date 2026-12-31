import type { Issue, Pull, Run } from './api';

export type PageId =
  | 'overview'
  | 'pipeline'
  | 'merge-lane'
  | 'issues'
  | 'runs'
  | 'settings';

export type RefreshIntervalMs = 0 | 15_000 | 30_000 | 60_000;

export type InspectableItem =
  | {
      readonly kind: 'issue';
      readonly lane: 'queue' | 'triage';
      readonly item: Issue;
    }
  | { readonly kind: 'pull'; readonly item: Pull }
  | { readonly kind: 'run'; readonly item: Run };

export type ConfirmRequest = {
  readonly title: string;
  readonly description: string;
  readonly confirmLabel: string;
  readonly tone?: 'danger' | 'warning' | 'accent';
  readonly onConfirm: () => void;
};

export type SessionActionEntry = {
  readonly id: string;
  readonly at: string;
  readonly label: string;
  readonly detail: string;
  readonly ok: boolean;
};
