import { requestPersonalDataExportMutation } from '@product/account-privacy-shared/request-personal-data-export-mutation';
import { usePermissions } from '@product/permissions-client/use-permissions';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { createTimedValue } from '@platform/clock-client/solid';
import { useLingui } from '@platform/lingui-solid-client/macro';
import type { Decision } from '@platform/permissions-shared/decision';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { explained } from '@platform/ui-semantic-client/semantic-content';
import type { DenialView } from '@platform/ui-semantic-client/semantic-state';
import { type Accessor, createSignal } from 'solid-js';
import { privacyDenial } from './privacy-denial';
import type { ExportPhase } from './privacy-export-state';
import { exportPhaseAt, exportPhaseChangesAtMs } from './privacy-export-state';
import type { AccountPrivacyRow } from './use-account-privacy';
import { useOptionalDenialView } from './use-optional-denial-view';

function useExportRequest(onDenied: (decision: Decision) => void) {
  const { t } = useLingui();
  const client = useMutationClient();
  const permissions = usePermissions();
  return async () => {
    const decision = permissions.can(PERMISSION.profileExportData);
    if (!decision.allowed) {
      onDenied(decision);
      throw explained(t`The export was not requested. Use the choice shown.`);
    }
    const result = await client.mutate(requestPersonalDataExportMutation, {});
    if (result.ok) return;
    const refused = privacyDenial(
      result.failures[0],
      PERMISSION.profileExportData
    );
    if (refused !== null) {
      onDenied(refused);
      throw explained(t`The export was not requested. Use the choice shown.`);
    }
    throw explained(t`The export could not be requested. Try again.`);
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
  const [denial, setDenial] = createSignal<Decision | null>(null);
  const [replacing, setReplacing] = createSignal(false);
  const phase = createTimedValue<ExportPhase>(
    (nowMs) => exportPhaseAt(row(), nowMs),
    (current) => exportPhaseChangesAtMs(row(), current)
  );
  const requestExport = useExportRequest((decision) => {
    setDenial(decision);
    setReplacing(false);
  });
  return {
    phase,
    denial: useOptionalDenialView(denial, 'privacy-export-denial'),
    replacing,
    request: async () => {
      setDenial(null);
      await requestExport();
    },
    reviewReplace: () => setReplacing(true),
    cancelReplace: () => setReplacing(false),
  };
}
