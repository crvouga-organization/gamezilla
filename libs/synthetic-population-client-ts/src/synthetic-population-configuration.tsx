import {
  DEFAULT_SYNTHETIC_POPULATION_CONFIG,
  type SyntheticPopulationConfig,
  syntheticPopulationConfigSchema,
} from '@libs/synthetic-population-shared-ts/config';
import { numberFormat } from '@pkgs/intl-format-client-ts/intl-format';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Collection } from '@pkgs/ui-semantic-client-ts/semantic-collection';

import { Field } from '@pkgs/ui-semantic-client-ts/semantic-field';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { JSX } from '@solidjs/web';
import { createSignal, For } from 'solid-js';

const numericFields = [
  'desired',
  'capacityPerWorker',
  'leaseMs',
  'actionIntervalMs',
  'sessionMs',
] as const;
export type ConfigurationField =
  | (typeof numericFields)[number]
  | 'preferredVersion';
export type ConfigurationDraft = Record<ConfigurationField, string>;
type NumericField = (typeof numericFields)[number];

export function toConfigurationDraft(
  config: SyntheticPopulationConfig
): ConfigurationDraft {
  return {
    desired: String(config.desired),
    capacityPerWorker: String(config.capacityPerWorker),
    leaseMs: String(config.leaseMs),
    actionIntervalMs: String(config.actionIntervalMs),
    sessionMs: String(config.sessionMs),
    preferredVersion: config.preferredVersion,
  };
}

export function useSyntheticPopulationConfiguration() {
  const [fields, setFields] = createSignal(
    toConfigurationDraft(DEFAULT_SYNTHETIC_POPULATION_CONFIG)
  );
  let initialized = false;
  return {
    fields,
    initialize(config: SyntheticPopulationConfig) {
      if (initialized) return;
      initialized = true;
      setFields(toConfigurationDraft(config));
    },
    change(field: ConfigurationField, value: string) {
      setFields((previous) => ({ ...previous, [field]: value }));
    },
    candidate(
      config: SyntheticPopulationConfig | undefined
    ): SyntheticPopulationConfig | null {
      if (
        config === undefined ||
        numericFields.some((field) => !/^\d+$/.test(fields()[field]))
      )
        return null;
      const parsed = syntheticPopulationConfigSchema.safeParse({
        ...config,
        ...Object.fromEntries(
          numericFields.map((field) => [field, Number(fields()[field])])
        ),
        preferredVersion: fields().preferredVersion,
      });
      return parsed.success ? parsed.data : null;
    },
  };
}

function isNumericField(field: ConfigurationField): field is NumericField {
  return field !== 'preferredVersion';
}

function withinBounds(field: NumericField, value: string): boolean {
  return (
    /^\d+$/.test(value) &&
    syntheticPopulationConfigSchema.shape[field].safeParse(Number(value))
      .success
  );
}

function useOutOfBoundsError(): (
  field: ConfigurationField,
  value: string
) => string | undefined {
  const { t, i18n } = useLingui();
  return (field, value) => {
    if (!isNumericField(field) || withinBounds(field, value)) return undefined;
    const bounds = syntheticPopulationConfigSchema.shape[field];
    const format = numberFormat(i18n().locale);
    const min = format.format(bounds.minValue ?? 0);
    const max = format.format(bounds.maxValue ?? 0);
    return t`Enter a whole number from ${min} to ${max}`;
  };
}

/**
 * The configuration form, its fields inset in one panel; values are text
 * until the save validates them.
 */
export function SyntheticPopulationConfiguration(props: {
  fields: ConfigurationDraft;
  change: (field: ConfigurationField, value: string) => void;
}): JSX.Element {
  const { t } = useLingui();
  const outOfBounds = useOutOfBoundsError();
  const labels: Record<ConfigurationField, string> = {
    desired: t`Desired synthetic population`,
    capacityPerWorker: t`Admission limit per worker`,
    leaseMs: t`Worker Lease duration (milliseconds)`,
    actionIntervalMs: t`UI action interval (milliseconds)`,
    sessionMs: t`Session duration (milliseconds)`,
    preferredVersion: t`Version accepting new assignments`,
  };
  return (
    <Collection
      scope="topic"
      title={<Trans>Configuration</Trans>}
      note={
        <Trans>
          Capacity is bounded by each worker's resource limit. An empty version
          allows every healthy version to accept assignments.
        </Trans>
      }
    >
      <Section purpose="configuration">
        <For each={[...numericFields, 'preferredVersion'] as const}>
          {(field) => (
            <Field
              meaning={field === 'preferredVersion' ? 'text' : 'number'}
              label={labels[field]}
              value={props.fields[field]}
              error={outOfBounds(field, props.fields[field])}
              onEdit={(value) => props.change(field, value)}
              dataSet={{
                testid:
                  field === 'desired'
                    ? 'synthetic-population-desired-input'
                    : `synthetic-population-config-${field}`,
              }}
            />
          )}
        </For>
      </Section>
    </Collection>
  );
}
