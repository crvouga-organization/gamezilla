import { SYNTHETIC_USERS_PATH } from '@product/observatory-shared/observatory-routes';
import { DecisionGate } from '@product/permissions-client/decision-gate';
import { useDecision } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { DEFAULT_SYNTHETIC_POPULATION_CONFIG } from '@product/synthetic-population-shared/config';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { explained } from '@platform/ui-semantic-client/semantic-content';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import type { JSX } from '@solidjs/web';
import { createEffect } from 'solid-js';
import {
  toConfigurationDraft,
  useSyntheticPopulationConfiguration,
} from './synthetic-population-configuration';
import { SyntheticPopulationSettingsScreenView } from './synthetic-population-settings-screen-view';
import { usePopulationOperations } from './use-population-operations';
import { useSyntheticPopulationOverview } from './use-synthetic-population-overview';

function SettingsContent(): JSX.Element {
  const { t } = useLingui();
  const operations = usePopulationOperations();
  const router = useRouter();
  const draft = useSyntheticPopulationConfiguration();
  const population = useSyntheticPopulationOverview();
  createEffect(
    () => population.shown()?.config,
    (saved) => {
      if (saved !== undefined) draft.initialize(saved);
    }
  );
  const candidate = () => draft.candidate(population.shown()?.config);
  return (
    <SyntheticPopulationSettingsScreenView
      ready={population.shown() !== undefined}
      loading={population.loading()}
      failed={population.failed()}
      onRetry={() => {
        void population.reread();
      }}
      fields={draft.fields()}
      canSave={candidate() !== null}
      onChangeField={draft.change}
      onSave={async () => {
        const value = candidate();
        if (value === null)
          throw explained(t`Enter a valid desired synthetic population.`);
        await operations.configure(value);
      }}
      onCancel={() => router.push(SYNTHETIC_USERS_PATH)}
    />
  );
}

const INERT_FIELDS = toConfigurationDraft(DEFAULT_SYNTHETIC_POPULATION_CONFIG);

/** `/admin/observatory/synthetic-users/settings`: wires `SyntheticPopulationSettingsScreenView`, gated on configure. */
export function SyntheticPopulationSettingsScreen(): JSX.Element {
  const decision = useDecision(PERMISSION.syntheticPopulationConfigure);
  return (
    <DecisionGate
      decision={decision()}
      testId="synthetic-population-config-denied"
      denied={(denial) => (
        <SyntheticPopulationSettingsScreenView
          denial={denial}
          ready={false}
          loading={false}
          failed={false}
          onRetry={() => undefined}
          fields={INERT_FIELDS}
          canSave={false}
          onChangeField={() => undefined}
          onSave={async () => undefined}
          onCancel={() => undefined}
        />
      )}
    >
      <SettingsContent />
    </DecisionGate>
  );
}
