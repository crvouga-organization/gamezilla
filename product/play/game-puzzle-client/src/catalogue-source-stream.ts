import { assert } from '@platform/assert-shared/singleton';
import { boundedAttemptsAsync } from '@platform/async-shared/bounded-iteration';
import type { PuzzleCatalogueSource } from '@platform/turn-game-shared/game-puzzle-feed';
import {
  CatalogueSourceError,
  MAX_RECORD_BYTES,
  readCsvHeader,
  verifiedCatalogueHeader,
} from '@product/puzzle-import-shared/catalogue-csv-scan';
import { isZstdFile } from '@product/puzzle-import-shared/catalogue-zstd-stream';
import { decodedCatalogue } from './catalogue-decode';
import { readCatalogueFile } from './catalogue-file-reading';

const MAX_HEADER_READS = MAX_RECORD_BYTES + 2;

type HeaderSource = Pick<PuzzleCatalogueSource, 'name' | 'acceptsHeader'>;

function joined(parts: readonly Uint8Array[]): Uint8Array {
  const totalBytes = parts.reduce((n, part) => n + part.byteLength, 0);
  assert.nonNegativeInteger(
    totalBytes,
    'joined catalogue byte length must be a non-negative integer'
  );
  const out = new Uint8Array(totalBytes);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

async function checkedPrefix(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  source: HeaderSource
): Promise<Uint8Array> {
  const held: Uint8Array[] = [];
  const readUntilHeader = async (): Promise<Uint8Array | undefined> => {
    const next = await reader.read();
    if (!next.done) held.push(next.value);
    const bytes = joined(held);
    const header = readCsvHeader(
      bytes.subarray(0, MAX_RECORD_BYTES + 1),
      next.done
    );
    if (header.state !== 'ready') return undefined;
    verifiedCatalogueHeader(source, header.record);
    return bytes;
  };
  const prefix = await boundedAttemptsAsync(MAX_HEADER_READS, readUntilHeader);
  if (prefix === undefined)
    throw new CatalogueSourceError('The CSV contains an oversized record.');
  return prefix;
}

function headerChecked(
  stream: ReadableStream<Uint8Array>,
  source: HeaderSource,
  signal: AbortSignal
): ReadableStream<Uint8Array> {
  const reader = stream.getReader();
  let checked = false;
  const abort = () => {
    void reader.cancel().catch(() => undefined);
  };
  const detach = () => signal.removeEventListener('abort', abort);
  return new ReadableStream<Uint8Array>(
    {
      start() {
        if (signal.aborted) abort();
        else signal.addEventListener('abort', abort, { once: true });
      },
      async pull(controller) {
        try {
          signal.throwIfAborted();
          const next = checked
            ? await reader.read()
            : {
                done: false as const,
                value: await checkedPrefix(reader, source),
              };
          checked = true;
          signal.throwIfAborted();
          if (next.done) {
            detach();
            controller.close();
          } else controller.enqueue(next.value);
        } catch (error) {
          detach();
          abort();
          controller.error(signal.aborted ? signal.reason : error);
        }
      },
      cancel() {
        detach();
        return reader.cancel();
      },
    },
    { highWaterMark: 0 }
  );
}

export function catalogueSourceStream(
  file: File,
  source: HeaderSource,
  signal: AbortSignal
): ReadableStream<Uint8Array> {
  const read = isZstdFile(file.name)
    ? decodedCatalogue(file, source.name)
    : readCatalogueFile(file, source.name);
  return headerChecked(read, source, signal);
}
