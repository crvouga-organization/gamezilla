import type {
  LogRecordExporter,
  LogRecordProcessor,
  ReadableLogRecord,
  ReadWriteLogRecord,
} from '@opentelemetry/sdk-logs';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { FlushExportQueue } from './flush-export-queue';

export class FlushLogProcessor implements LogRecordProcessor {
  private readonly queue: FlushExportQueue<ReadableLogRecord>;
  constructor(exporter: LogRecordExporter) {
    assert.defined(exporter, 'flush log processor requires an exporter');
    this.queue = new FlushExportQueue(exporter);
  }
  onEmit(record: ReadWriteLogRecord): void {
    this.queue.add(record);
  }
  forceFlush(): Promise<void> {
    return this.queue.forceFlush();
  }
  shutdown(): Promise<void> {
    return this.queue.shutdown();
  }
}
