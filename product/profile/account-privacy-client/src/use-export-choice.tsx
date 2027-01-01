import { createTimedValue } from '@platform/clock-client/solid';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { explained } from '@platform/ui-semantic-client/semantic-content';
import type { DenialView } from '@platform/ui-semantic-client/semantic-state';
import { requestPersonalDataExportMutation } from '@product/account-privacy-shared/request-personal-data-export-mutation';
import { usePermissions } from '@product/permissions-client/use-permissions';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { type Accessor, createSignal } from 'solid-js';
import { privacyDenial, usePrivacyRefusal } from './privacy-denial';
import type { ExportPhase } from './privacy-export-state';
import { exportPhaseAt, exportPhaseChangesAtMs } from './privacy-export-state';
import type { AccountPrivacyRow } from './use-account-privacy';
import { useOptionalDenialView } from './use-optional-denial-view';

function useExportRequest(cancelReplace: () => void) {
  const { t } = useLingui();
  const client = useMutationClient();
  const permissions = usePermissions();
  const refusal = usePrivacyRefusal();
  const request = async () => {
    const record = refusal.begin();
    const decision =
      refusal.denial() ?? permissions.can(PERMISSION.profileExportData);
    if (!decision.allowed) {
      record(decision);
      cancelReplace();
      throw explained(t`The export was not requested.`);
    }
    const result = await client.mutate(requestPersonalDataExportMutation, {});
    if (result.ok) return;
    const refused = privacyDenial(
      result.failures[0],
      PERMISSION.profileExportData,
      decision.policyVersion
    );
    if (refused !== null) {
      record(refused);
      cancelReplace();
      throw explained(t`The export was not requested.`);
    }
    throw explained(t`The export could not be requested. Try again.`);
  };
  return {
    request,
    denial: useOptionalDenialView(refusal.denial, 'privacy-export-denial'),
  };
}

export type ExportChoiceState = {
  readonly phase: Accessor<ExportPhase>;
  readonly denial: Accessor<DenialView | undefined>;
  readonly replacing: Accessor<boolean>;
  readonly request: () => Promise<void>;
  readonly reviewReplace: () => void;
  readonly cancelReplace: () => void;
};

export function useExportChoice(
  row: Accessor<AccountPrivacyRow | null>
): ExportChoiceState {
  const [replacing, setReplacing] = createSignal(false);
  const phase = createTimedValue<ExportPhase>(
    (nowMs) => exportPhaseAt(row(), nowMs),
    (current) => exportPhaseChangesAtMs(row(), current)
  );
  const cancelReplace = () => setReplacing(false);
  const { request, denial } = useExportRequest(cancelReplace);
  return {
    phase,
    denial,
    replacing,
    request,
    reviewReplace: () => setReplacing(true),
    cancelReplace,
  };
}
