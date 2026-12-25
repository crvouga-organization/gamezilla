import type { DenialView } from '@platform/ui-semantic-client/semantic-state';
import {
  EXPORT_DOWNLOADABLE_MS,
  exportDownloadable,
  exportReadyByMs,
  timestampMs,
} from './privacy-dates';
import type { AccountPrivacyRow } from './use-account-privacy';

export type ExportPhase = 'none' | 'preparing' | 'overdue' | 'readyToReplace';

export type ExportDownloadState =
  | { readonly kind: 'none' }
  | { readonly kind: 'ownerDenied' }
  | { readonly kind: 'expired' }
  | { readonly kind: 'arriving' }
  | { readonly kind: 'denied'; readonly denial: DenialView }
  | {
      readonly kind: 'ready';
      readonly summary: string;
      readonly detail: string;
    };

export function exportPhaseAt(
  row: AccountPrivacyRow | null,
  nowMs: number
): ExportPhase {
  const readyBy = exportReadyByMs(row?.requested_at);
  if (row?.export_status === 'Preparing')
    return readyBy !== null && nowMs >= readyBy ? 'overdue' : 'preparing';
  if (row?.export_status === 'Ready' && exportDownloadable(row.ready_at, nowMs))
    return 'readyToReplace';
  return 'none';
}

export function exportPhaseChangesAtMs(
  row: AccountPrivacyRow | null,
  phase: ExportPhase
): number | null {
  if (phase === 'preparing') return exportReadyByMs(row?.requested_at);
  const readyAt = timestampMs(row?.ready_at);
  return phase === 'readyToReplace' && readyAt !== null
    ? readyAt + EXPORT_DOWNLOADABLE_MS
    : null;
}
