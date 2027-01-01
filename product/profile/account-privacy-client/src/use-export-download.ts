import { createSteadyEffect } from '@platform/clock-client/steady';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import type { DenialView } from '@platform/ui-semantic-client/semantic-state';
import { useMyId } from '@product/auth-client/use-current-user';
import { useDenialView } from '@product/permissions-client/denial-surface';
import { useDecision } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { decidePrivacyExportOwner } from '@product/permissions-shared/privacy-permission';
import { type Accessor, createMemo } from 'solid-js';
import type { ExportDownloadState, ExportPhase } from './privacy-export-state';
import type { AccountPrivacyRow } from './use-account-privacy';

export function useExportDownload(
  row: Accessor<AccountPrivacyRow | null>,
  ownerId: Accessor<string>,
  phase: Accessor<ExportPhase>,
  requestDenial: Accessor<DenialView | undefined>
): Accessor<ExportDownloadState> {
  const myId = useMyId();
  const engine = useSyncEngine();
  const access = useDecision(PERMISSION.profileExportData);
  const decision = () => decidePrivacyExportOwner(access(), myId(), ownerId());
  const denial = useDenialView({
    get decision() {
      return decision();
    },
    testId: 'privacy-download-denial',
  });
  const fresh = () => phase() === 'readyToReplace';
  const downloadAccount = createMemo(() =>
    decision().allowed && fresh() && !requestDenial() ? ownerId() : null
  );
  createSteadyEffect(
    () => downloadAccount(),
    (accountId) => {
      if (accountId === null) return;
      const subscription = engine.subscribeQuery('downloadPersonalDataExport', {
        accountId,
      });
      return () => subscription.unsubscribe();
    }
  );
  return createMemo((): ExportDownloadState => {
    if (decision().reason === 'restricted') return { kind: 'ownerDenied' };
    const current = row();
    const status = current?.export_status;
    if (status !== 'Ready' && status !== 'Expired') return { kind: 'none' };
    if (!fresh()) return { kind: 'expired' };
    if (!decision().allowed) return { kind: 'denied', denial: denial() };
    const refused = requestDenial();
    if (refused) return { kind: 'denied', denial: refused };
    const summary = current?.export_summary;
    const detail = current?.export_detail;
    return summary && detail
      ? { kind: 'ready', summary, detail }
      : { kind: 'arriving' };
  });
}
