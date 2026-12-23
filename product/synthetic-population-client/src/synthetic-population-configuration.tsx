import {
  DEFAULT_SYNTHETIC_POPULATION_CONFIG,
  type SyntheticPopulationConfig,
  syntheticPopulationConfigSchema,
} from '@product/synthetic-population-shared/config';
import { plural } from '@lingui/core/macro';
import { assert } from '@platform/assert-shared/singleton';
import { numberFormat } from '@platform/intl-format-client/intl-format';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Collection } from '@platform/ui-semantic-client/semantic-collection';

import { Field } from '@platform/ui-semantic-client/semantic-field';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import type { JSX } from '@solidjs/web';
import { createSignal, For } from 'solid-js';
import { useDurationLabel } from './synthetic-user-labels';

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

const SECOND_MS = 1_000;
const MINUTE_MS = 60 * SECOND_MS;
const HOUR_MS = 60 * MINUTE_MS;

const STORED_PER_UNIT: Readonly<Record<NumericField, number>> = {
  desired: 1,
  capacityPerWorker: 1,
  leaseMs: SECOND_MS,
  actionIntervalMs: 1,
  sessionMs: MINUTE_MS,
};

function stored(field: NumericField, typed: string): number | null {
  if (!/^\d+(\.\d+)?$/.test(typed)) return null;
  const exact = Number(typed) * STORED_PER_UNIT[field];
  const whole = Math.round(exact);
  return Math.abs(exact - whole) < 1e-6 ? whole : null;
}

export function toConfigurationDraft(
  config: SyntheticPopulationConfig
): ConfigurationDraft {
  const typed = (field: NumericField) => {
    const unit = STORED_PER_UNIT[field];
    assert.positive(unit, 'stored unit scale must be positive');
    return String(config[field] / unit);
  };
  return {
    desired: typed('desired'),
    capacityPerWorker: typed('capacityPerWorker'),
    leaseMs: typed('leaseMs'),
    actionIntervalMs: typed('actionIntervalMs'),
    sessionMs: typed('sessionMs'),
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
      const numbers = numericFields.map(
        (field) => [field, stored(field, fields()[field])] as const
      );
      if (config === undefined || numbers.some(([, value]) => value === null))
        return null;
      const parsed = syntheticPopulationConfigSchema.safeParse({
        ...config,
        ...Object.fromEntries(numbers),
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
  const number = stored(field, value);
  return (
    number !== null &&
    syntheticPopulationConfigSchema.shape[field].safeParse(number).success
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
    const unit = STORED_PER_UNIT[field];
    assert.positive(unit, 'stored unit scale must be positive');
    const min = format.format((bounds.minValue ?? 0) / unit);
    const max = format.format((bounds.maxValue ?? 0) / unit);
    return t`Enter a whole number from ${min} to ${max}`;
  };
}

function useLabel(): (field: ConfigurationField) => string {
  const { t } = useLingui();
  return (field) =>
    ({
      desired: () => t`Desired synthetic population`,
      capacityPerWorker: () => t`Synthetic Users per worker`,
      leaseMs: () => t`Worker Lease (seconds)`,
      actionIntervalMs: () => t`Wait between UI actions (milliseconds)`,
      sessionMs: () => t`Session length (minutes)`,
      preferredVersion: () => t`Version accepting new assignments`,
    })[field]();
}

function useHelp(): (
  field: ConfigurationField,
  fields: ConfigurationDraft
) => string {
  const { t } = useLingui();
  const duration = useDurationLabel();
  const length = (field: NumericField, typed: string) => {
    const milliseconds = withinBounds(field, typed)
      ? stored(field, typed)
      : null;
    const alreadyPlain =
      STORED_PER_UNIT[field] !== 1 && (milliseconds ?? 0) < HOUR_MS;
    return milliseconds === null || alreadyPlain
      ? ''
      : ` ${duration(milliseconds)}.`;
  };
  const workersNeeded = (fields: ConfigurationDraft) => {
    const desired = stored('desired', fields.desired);
    const each = stored('capacityPerWorker', fields.capacityPerWorker);
    if (desired === null || each === null || each === 0 || desired === 0)
      return '';
    const workers = Math.ceil(desired / each);
    const need = plural(workers, {
      one: 'Needs at least # ready worker.',
      other: 'Needs at least # ready workers.',
    });
    return ` ${need}`;
  };
  return (field, fields) =>
    ({
      desired: () =>
        t`How many Synthetic Users should be online. 0 stops them all.` +
        workersNeeded(fields),
      capacityPerWorker: () =>
        t`The most one worker runs at once. A worker's own resource limit can lower it.`,
      leaseMs: () =>
        t`A worker with no heartbeat for this long counts as unreachable.`,
      actionIntervalMs: () =>
        t`How long a Synthetic User waits between one UI action and the next.` +
        length('actionIntervalMs', fields.actionIntervalMs),
      sessionMs: () =>
        t`How long a Synthetic User's session runs.` +
        length('sessionMs', fields.sessionMs),
      preferredVersion: () =>
        t`Leave empty to let every healthy version accept assignments.`,
    })[field]();
}

const SIZE_FIELDS = ['desired', 'capacityPerWorker'] as const;
const RUN_FIELDS = [
  'leaseMs',
  'actionIntervalMs',
  'sessionMs',
  'preferredVersion',
] as const;

function ConfigurationFields(props: {
  each: readonly ConfigurationField[];
  fields: ConfigurationDraft;
  change: (field: ConfigurationField, value: string) => void;
}): JSX.Element {
  const outOfBounds = useOutOfBoundsError();
  const label = useLabel();
  const help = useHelp();
  return (
    <Section purpose="configuration">
      <For each={props.each}>
        {(field) => (
          <Field
            meaning={field === 'preferredVersion' ? 'text' : 'number'}
            label={label(field)}
            value={props.fields[field]}
            error={outOfBounds(field, props.fields[field])}
            help={help(field, props.fields)}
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
  );
}

/**
 * The configuration form in two panels: how big the population is (the
 * setting changed most, first), then how its Synthetic Users run. Each
 * field says under it what it does, in the unit it is typed in; values are
 * text until the save validates them.
 */
export function SyntheticPopulationConfiguration(props: {
  fields: ConfigurationDraft;
  change: (field: ConfigurationField, value: string) => void;
}): JSX.Element {
  return (
    <>
      <Collection scope="topic" title={<Trans>Size</Trans>}>
        <ConfigurationFields
          each={SIZE_FIELDS}
          fields={props.fields}
          change={props.change}
        />
      </Collection>
      <Collection scope="topic" title={<Trans>How they run</Trans>}>
        <ConfigurationFields
          each={RUN_FIELDS}
          fields={props.fields}
          change={props.change}
        />
      </Collection>
    </>
  );
}
