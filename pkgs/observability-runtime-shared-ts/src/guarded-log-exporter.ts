import type { Counter, Meter } from '@opentelemetry/api';
import type {
  LogRecordExporter,
  ReadableLogRecord,
} from '@opentelemetry/sdk-logs';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { EventContract } from '@pkgs/observability-root-shared-ts/event-contract';
import { validateEvent } from '@pkgs/observability-root-shared-ts/event-contract';
import { SCHEMA_VIOLATIONS_METRIC } from '@pkgs/observability-root-shared-ts/pipeline-metrics';
import { allowlistedAttributes } from '@pkgs/observability-root-shared-ts/redaction';

const ENVELOPE_KEYS = new Set([
  'event.id',
  'event.version',
  'event.delivery',
  'event.synthetic',
]);

export class GuardedLogExporter implements LogRecordExporter {
  readonly #violations: Counter | undefined;
  readonly #contracts: Map<string, EventContract>;
  readonly #exporter: LogRecordExporter;

  constructor(
    exporter: LogRecordExporter,
    contracts: readonly EventContract[],
    meter?: Meter
  ) {
    assert.defined(exporter, 'guarded log exporter requires an exporter');
    assert.array(contracts, 'event contracts must be an array');
    this.#exporter = exporter;
    this.#violations = meter?.createCounter(SCHEMA_VIOLATIONS_METRIC.name, {
      description: SCHEMA_VIOLATIONS_METRIC.description,
      unit: SCHEMA_VIOLATIONS_METRIC.unit,
    });
    this.#contracts = new Map(
      contracts.map((contract) => [contract.name, contract])
    );
    if (this.#contracts.size !== contracts.length)
      throw new Error('Duplicate event contracts');
  }

  export(
    records: ReadableLogRecord[],
    callback: Parameters<LogRecordExporter['export']>[1]
  ): void {
    const safe = records.flatMap((record) => {
      const attributes = this.safeAttributes(record);
      if (attributes === undefined) return [];
      return [
        {
          hrTime: record.hrTime,
          hrTimeObserved: record.hrTimeObserved,
          resource: record.resource,
          droppedAttributesCount: record.droppedAttributesCount,
          ...(record.spanContext === undefined
            ? {}
            : { spanContext: record.spanContext }),
          ...(record.eventName === undefined
            ? {}
            : { eventName: record.eventName }),
          ...(record.severityNumber === undefined
            ? {}
            : { severityNumber: record.severityNumber }),
          ...(record.severityText === undefined
            ? {}
            : { severityText: record.severityText }),
          attributes,
          body: record.eventName ?? formatLogName(attributes['app.log.name']),
          instrumentationScope: { name: '@pkgs/observability' },
        },
      ];
    });
    if (records.length > safe.length)
      this.#violations?.add(records.length - safe.length);
    if (safe.length === 0) callback({ code: 0 });
    else this.#exporter.export(safe, callback);
  }

  private safeAttributes(record: ReadableLogRecord) {
    if (record.eventName === undefined)
      return allowlistedAttributes(attributeInput(record.attributes));
    const contract = this.#contracts.get(record.eventName);
    if (contract === undefined || !isAcceptedEvent(contract, record))
      return undefined;
    return record.attributes;
  }

  forceFlush(): Promise<void> {
    return this.#exporter.forceFlush();
  }
  shutdown(): Promise<void> {
    return this.#exporter.shutdown();
  }
}

function isAcceptedEvent(
  contract: EventContract,
  record: ReadableLogRecord
): boolean {
  const { attributes } = record;
  const payload = Object.fromEntries(
    Object.entries(attributes).filter(([key]) => !ENVELOPE_KEYS.has(key))
  );
  return (
    validateEvent(contract, payload) &&
    isEventId(attributes['event.id']) &&
    attributes['event.version'] === contract.version &&
    attributes['event.delivery'] === contract.delivery &&
    isOptionalSynthetic(attributes['event.synthetic'])
  );
}

function isEventId(id: unknown): boolean {
  return (
    typeof id === 'string' &&
    id.length > 0 &&
    id.length <= 256 &&
    !/\s|@/.test(id)
  );
}

function isOptionalSynthetic(value: unknown): boolean {
  return value === undefined || typeof value === 'boolean';
}

type LogScalar = string | number | boolean;
type LogAttrValue = LogScalar | (LogScalar | null | undefined)[];

function formatLogName(value: unknown): string {
  return isScalar(value) ? String(value) : 'diagnostic';
}

function attributeInput(
  attributes: ReadableLogRecord['attributes']
): Record<string, LogAttrValue> {
  const kept: [string, LogAttrValue][] = [];
  for (const [key, value] of Object.entries(attributes)) {
    if (isAttributeValue(value)) kept.push([key, value]);
  }
  return Object.fromEntries(kept);
}

function isAttributeValue(value: unknown): value is LogAttrValue {
  if (Array.isArray(value))
    return value.every(
      (item) => item === null || item === undefined || isScalar(item)
    );
  return isScalar(value);
}

function isScalar(value: unknown): value is LogScalar {
  return (
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean'
  );
}
